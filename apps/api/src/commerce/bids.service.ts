import {
  ApiErrorCode,
  bidHistoryResponseSchema,
  placeBidResponseSchema,
  getBidRule,
  type AuthPrincipal,
  type PlaceBidRequest,
  type PublicLot,
} from '@bidplace/contracts';
import { Prisma } from '@bidplace/database';
import { HttpException, Injectable } from '@nestjs/common';
import { RateLimitService } from '../antifraud';
import { PrismaService, runTradeMutation } from '../core/database';
import { AppException } from '../core/errors';
import { dbNow } from '../core/time';
import { assertBidAmount, extendedDeadline } from './auction-pricing';
import {
  CommerceGuards,
  currentTradeActor,
  listingNotFound,
  loadTradeListing,
  type TradeListing,
} from './commerce-guards';
import { auctionPrice, toPublicLot } from './commerce.mapper';

// An anonymous number belongs to this auction. Keep voided facts in the numbering
// only, so subsequent voids cannot rename participants in earlier receipts.
const participantNumbers = (id: string) => Prisma.sql`
  WITH firsts AS (
    SELECT DISTINCT ON (bidder_user_id) bidder_user_id, created_at,id FROM bids
    WHERE listing_id=${id}::uuid ORDER BY bidder_user_id,created_at,id
  ), numbered AS (
    SELECT bidder_user_id, ('Участник ' || row_number() OVER (ORDER BY created_at,id)) AS label FROM firsts
  )`;

@Injectable()
export class BidsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly guards: CommerceGuards,
    private readonly limits: RateLimitService,
  ) {}

  async placeBid(
    auth: AuthPrincipal,
    listingId: string,
    input: PlaceBidRequest,
  ) {
    const admit = this.guards.prepareAdmission('AUCTION');
    const result = await runTradeMutation(this.prisma, async (tx) => {
      const now = await dbNow(tx);
      const listing = await loadTradeListing(tx, listingId);
      if (listing.type !== 'AUCTION') return listingNotFound();
      const actor = await currentTradeActor(tx, auth);
      const existing = await tx.bid.findUnique({
        where: {
          listingId_bidderUserId_idempotencyKey: {
            listingId,
            bidderUserId: auth.sub,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existing) {
        if (existing.amountMinor !== input.amountMinor)
          throw new AppException({
            status: 409,
            code: ApiErrorCode.IDEMPOTENCY_KEY_REUSED,
            message: 'Bid key reused with different amount',
          });
        // The accepted bid is immutable; the accompanying current lot must never
        // suggest that a subsequently outbid/voided bidder is still leading.
        const viewer = await this.guards.describeBuyer(tx, {
          listing,
          auth,
          actor,
          now,
          admissionsOpen: admit.available,
        });
        return this.receipt(tx, listing, existing, auth.sub, now, viewer);
      }
      if (!admit.available) throw admit.error;
      const rulesVersion = admit.version;
      // Debit only a new intent against a real visible auction. Rejected domain
      // attempts still count; no bid/price write has happened in this block.
      const allowed = await this.limits.consume(
        'commerce:bid-attempt',
        auth.sub + ':' + listing.id,
        10,
        60_000,
        tx,
      );
      if (!allowed) return new HttpException('Too many bid attempts', 429);
      try {
        await this.guards.assertBuyerEligible(
          tx,
          {
            auth,
            listing,
            now,
            rulesVersion,
            actor,
          },
          () => assertBidAmount(auctionPrice(listing), input.amountMinor),
        );
      } catch (error) {
        if (
          error instanceof HttpException &&
          error.getStatus() >= 400 &&
          error.getStatus() < 500
        )
          return error;
        throw error;
      }
      return this.recordBid(tx, listing, auth, input, now);
    });
    if (result instanceof HttpException) throw result;
    return result;
  }

  private async recordBid(
    tx: Prisma.TransactionClient,
    listing: TradeListing,
    auth: AuthPrincipal,
    input: PlaceBidRequest,
    now: Date,
  ) {
    if (!listing.endsAt || !listing.originalEndsAt)
      throw new Error('Missing auction deadline');
    const endsAt = extendedDeadline(
      listing.endsAt,
      listing.originalEndsAt,
      now,
      getBidRule(listing.currency, listing.stepRuleVersion),
    );
    const bid = await tx.bid.create({
      data: {
        listingId: listing.id,
        bidderUserId: auth.sub,
        idempotencyKey: input.idempotencyKey,
        amountMinor: input.amountMinor,
        createdAt: now,
      },
    });
    await tx.listing.update({
      where: { id: listing.id },
      data: {
        status: 'LIVE',
        endsAt,
        currentPriceMinor: input.amountMinor,
        bidCount: { increment: 1 },
      },
    });
    return this.receipt(
      tx,
      {
        ...listing,
        status: 'LIVE',
        endsAt,
        currentPriceMinor: input.amountMinor,
        bidCount: listing.bidCount + 1,
      },
      bid,
      auth.sub,
      now,
      {
        role: 'buyer',
        canCancel: false,
        isLeading: true,
        blockedReason: ApiErrorCode.BID_ALREADY_LEADING,
      },
    );
  }

  private async receipt(
    tx: Prisma.TransactionClient,
    listing: TradeListing,
    bid: { id: string; amountMinor: number; createdAt: Date },
    buyerId: string,
    now: Date,
    viewer: PublicLot['viewer'],
  ) {
    const [participant] = await tx.$queryRaw<
      { label: string }[]
    >`${participantNumbers(listing.id)} SELECT label FROM numbered WHERE bidder_user_id=${buyerId}::uuid`;
    if (!participant) throw new Error('Missing participant on a persisted bid');
    return placeBidResponseSchema.parse({
      bid: {
        id: bid.id,
        amountMinor: bid.amountMinor,
        createdAt: bid.createdAt.toISOString(),
        participantLabel: participant.label,
      },
      lot: toPublicLot(listing, now, viewer),
    });
  }

  list(listingId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const lot = await loadTradeListing(tx, listingId);
        if (lot.type !== 'AUCTION') return listingNotFound();
        const rows = await tx.$queryRaw<
          { amountMinor: number; createdAt: Date; participantLabel: string }[]
        >`
        ${participantNumbers(listingId)}
        SELECT b.amount_minor AS "amountMinor", b.created_at AS "createdAt", n.label AS "participantLabel"
        FROM bids b JOIN numbered n USING(bidder_user_id)
        WHERE b.listing_id=${listingId}::uuid AND b.voided_at IS NULL
        ORDER BY b.created_at DESC,b.id DESC LIMIT 20`;
        return bidHistoryResponseSchema.parse({
          bids: rows.map((r) => ({
            ...r,
            createdAt: r.createdAt.toISOString(),
          })),
        });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
