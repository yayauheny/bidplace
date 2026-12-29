import {
  ApiErrorCode,
  COMMERCE_LIMITS,
  type AuthPrincipal,
  type ListingType,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import {
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { assertCurrentTradeRules } from '../auth/legal-acceptance';
import { readPublishedTradeRules } from '../auth/legal-documents';
import { SERVER_ENV, type ServerEnv } from '../core/config';
import { AppException } from '../core/errors';
import { publicWorkWhere } from '../products/public-visibility';
import { reservationCounts } from './reservation-counts';
import { authorMayWithdraw, effectiveListingState } from './listing-state';

export const tradeProjection = {
  work: { select: { author: { select: { userId: true } } } },
  orders: {
    select: { status: true },
    where: { status: { in: ['ACTIVE', 'COMPLETED'] } },
    take: 1,
  },
} satisfies Prisma.ListingInclude;
export type TradeListing = Prisma.ListingGetPayload<{
  include: typeof tradeProjection;
}>;
export const bestBidOrder = [
  { amountMinor: 'desc' },
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.BidOrderByWithRelationInput[];

export function listingNotFound(): never {
  throw new AppException({
    status: 404,
    code: ApiErrorCode.LISTING_NOT_FOUND,
    message: 'Listing not found',
  });
}
export async function loadTradeListing(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<TradeListing> {
  const listing = await tx.listing.findFirst({
    where: { id, work: publicWorkWhere },
    include: tradeProjection,
  });
  return listing ?? listingNotFound();
}

export async function currentTradeActor(
  tx: Prisma.TransactionClient,
  auth: AuthPrincipal,
) {
  const actor = await tx.user.findUnique({
    where: { id: auth.sub },
    select: {
      status: true,
      role: true,
      sessionVersion: true,
      emailVerifiedAt: true,
      tradeBlockedAt: true,
      contactPhone: true,
      contactTelegram: true,
      contactVk: true,
      contactInstagram: true,
    },
  });
  if (
    !actor ||
    actor.status !== 'ACTIVE' ||
    auth.sessionVersion !== actor.sessionVersion
  )
    throw new UnauthorizedException('Session changed');
  return actor;
}

type BuyerContext = {
  auth: AuthPrincipal;
  listing: TradeListing;
  now: Date;
  actor?: Awaited<ReturnType<typeof currentTradeActor>>;
  admissionsOpen?: boolean;
};

function blocked(code: ApiErrorCode): never {
  const conflict =
    code === ApiErrorCode.BID_ALREADY_LEADING ||
    code === ApiErrorCode.LISTING_NOT_OPEN ||
    code === ApiErrorCode.BUYER_ORDER_LIMIT;
  throw new AppException({
    status: conflict ? 409 : 403,
    code,
    message: 'Trade action not available',
  });
}

@Injectable()
export class CommerceGuards {
  constructor(@Inject(SERVER_ENV) private readonly env: ServerEnv) {}

  modeEnabled(type: ListingType) {
    return type === 'AUCTION'
      ? this.env.COMMERCE_AUCTIONS_ENABLED
      : this.env.COMMERCE_FIXED_ENABLED;
  }
  // Release flags may disable *new* promises. They never erase an existing order or stop settling it.
  requireMode(type: ListingType): string {
    if (!this.modeEnabled(type))
      throw new NotFoundException('Trade mode unavailable');
    return readPublishedTradeRules().version;
  }
  // Read published documents outside the database lock. An accepted receipt is
  // not a new commitment and must survive an operator disabling admissions.
  prepareAdmission(type: ListingType) {
    try {
      const version = this.requireMode(type);
      return { available: true, version } as const;
    } catch (error) {
      if (
        !(
          error instanceof NotFoundException ||
          error instanceof ServiceUnavailableException
        )
      )
        throw error;
      return { available: false, error } as const;
    }
  }
  availability() {
    const auction = this.modeEnabled('AUCTION');
    const fixed = this.modeEnabled('FIXED');
    if (!auction && !fixed) return { auction: false, fixed: false };
    try {
      readPublishedTradeRules();
    } catch (err) {
      if (!(err instanceof ServiceUnavailableException)) throw err;
      return { auction: false, fixed: false };
    }
    return { auction, fixed };
  }

  private async buyerPosition(
    tx: Prisma.TransactionClient,
    input: BuyerContext,
  ) {
    const { auth, listing, now } = input;
    const actor = input.actor ?? (await currentTradeActor(tx, auth));
    const top =
      listing.type === 'AUCTION' && listing.bidCount > 0
        ? await tx.bid.findFirst({
            where: { listingId: listing.id, voidedAt: null },
            orderBy: bestBidOrder,
            select: { bidderUserId: true },
          })
        : null;
    const role =
      actor.role === 'ADMIN'
        ? 'admin'
        : listing.work.author.userId === auth.sub
          ? 'seller'
          : 'buyer';
    const isLeading = top?.bidderUserId === auth.sub;
    let blockedReason: ApiErrorCode | null = null;
    if (
      effectiveListingState(listing, now) !== 'LIVE' ||
      input.admissionsOpen === false ||
      !this.modeEnabled(listing.type)
    )
      blockedReason = ApiErrorCode.LISTING_NOT_OPEN;
    else if (role === 'admin') blockedReason = ApiErrorCode.ADMIN_BID_FORBIDDEN;
    else if (role === 'seller') blockedReason = ApiErrorCode.SELF_BID_FORBIDDEN;
    else if (actor.tradeBlockedAt) blockedReason = ApiErrorCode.BUYER_BLOCKED;
    else if (!actor.emailVerifiedAt)
      blockedReason = ApiErrorCode.EMAIL_VERIFICATION_REQUIRED;
    else if (isLeading) blockedReason = ApiErrorCode.BID_ALREADY_LEADING;
    else if (
      ![
        actor.contactPhone,
        actor.contactTelegram,
        actor.contactInstagram,
        actor.contactVk,
      ].some((v) => v?.trim())
    )
      blockedReason = ApiErrorCode.BUYER_CONTACTS_REQUIRED;
    return { role, isLeading, blockedReason } as const;
  }
  private async atCap(tx: Prisma.TransactionClient, buyerId: string) {
    const [buyer] = await reservationCounts(tx, [buyerId]);
    return buyer!.count >= COMMERCE_LIMITS.buyerActiveOrders;
  }
  async describeBuyer(tx: Prisma.TransactionClient, input: BuyerContext) {
    const position = await this.buyerPosition(tx, input);
    const lot = input.listing;
    const canCancel =
      position.role === 'seller' &&
      authorMayWithdraw(lot.status, lot.bidCount > 0) &&
      !(await tx.bid.findFirst({
        where: { listingId: lot.id },
        select: { id: true },
      }));
    if (!position.blockedReason && (await this.atCap(tx, input.auth.sub)))
      return {
        ...position,
        canCancel,
        blockedReason: ApiErrorCode.BUYER_ORDER_LIMIT,
      };
    return { ...position, canCancel };
  }
  async assertBuyerEligible(
    tx: Prisma.TransactionClient,
    input: BuyerContext & { rulesVersion: string },
    validateQuote?: () => void,
  ) {
    const position = await this.buyerPosition(tx, input);
    if (position.blockedReason) blocked(position.blockedReason);
    // Stale bids are the common race loser. Preserve ownership/leading errors,
    // but do not query capacity and both contracts for a rejected price.
    validateQuote?.();
    if (await this.atCap(tx, input.auth.sub))
      blocked(ApiErrorCode.BUYER_ORDER_LIMIT);
    await assertCurrentTradeRules(
      tx,
      input.auth.sub,
      input.rulesVersion,
      input.listing.work.author.userId,
    );
  }
}
