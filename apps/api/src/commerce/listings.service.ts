import {
  ApiErrorCode,
  currentBidRuleVersion,
  type AdminRemoveListingRequest,
  type AuthPrincipal,
  type CreateListingRequest,
} from '@bidplace/contracts';
import { Injectable, NotFoundException } from '@nestjs/common';
import { assertActiveAdmin } from '../admin/admin-authorization';
import { assertCurrentTradeRules } from '../auth/legal-acceptance';
import { PrismaService, runTradeMutation } from '../core/database';
import { AppException } from '../core/errors';
import { dbNow } from '../core/time';
import {
  assertNoActiveSale,
  mutationActor,
} from '../products/product-write-guard';
import { publicWorkWhere } from '../products/public-visibility';
import {
  CommerceGuards,
  currentTradeActor,
  listingNotFound,
  tradeProjection,
} from './commerce-guards';
import { toPublicLot } from './commerce.mapper';
import {
  authorMayWithdraw,
  listingSchedule,
  OPEN_LISTING_STATUSES,
} from './listing-state';

@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly guards: CommerceGuards,
  ) {}

  async create(
    auth: AuthPrincipal,
    workId: string,
    input: CreateListingRequest,
  ) {
    const version = this.guards.requireMode(input.type);
    return runTradeMutation(this.prisma, async (tx) => {
      const now = await dbNow(tx);
      const actor = await currentTradeActor(tx, auth);
      const work = await tx.work.findFirst({
        where: {
          AND: [publicWorkWhere, { id: workId, author: { userId: auth.sub } }],
        },
        select: { id: true },
      });
      if (!work || !actor.emailVerifiedAt || actor.role !== 'USER')
        throw new NotFoundException('Public work not found');
      await assertCurrentTradeRules(tx, auth.sub, version);
      await assertNoActiveSale(tx, { workId });
      if (
        await tx.order.findFirst({
          where: { workId, status: 'COMPLETED' },
          select: { id: true },
        })
      )
        throw new AppException({
          status: 409,
          code: ApiErrorCode.PRODUCT_ALREADY_SOLD,
          message: 'Work has already been sold',
        });
      const { startsAt, endsAt, status } = listingSchedule(input, now);
      const row = await tx.listing.create({
        data: {
          workId,
          type: input.type,
          status,
          startsAt,
          endsAt,
          originalEndsAt: endsAt,
          currency: input.currency,
          contactWindowHours: input.contactWindowHours,
          priceMinor:
            input.type === 'FIXED' ? input.priceMinor : input.startPriceMinor,
          currentPriceMinor:
            input.type === 'AUCTION' ? input.startPriceMinor : null,
          stepRuleVersion:
            input.type === 'AUCTION'
              ? currentBidRuleVersion(input.currency)
              : null,
        },
      });
      return {
        id: row.id,
        status,
        type: row.type,
        contactWindowHours: row.contactWindowHours,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() ?? null,
      };
    });
  }

  cancelByAuthor(auth: AuthPrincipal, listingId: string) {
    return runTradeMutation(this.prisma, async (tx) => {
      const actor = await currentTradeActor(tx, auth);
      const listing = await tx.listing.findFirst({
        where: { id: listingId, work: { author: { userId: auth.sub } } },
        select: { id: true, status: true, _count: { select: { bids: true } } },
      });
      if (!listing || !actor.emailVerifiedAt || actor.role !== 'USER')
        return listingNotFound();
      if (!authorMayWithdraw(listing.status, listing._count.bids !== 0))
        throw new AppException({
          status: 409,
          code: ApiErrorCode.CONFLICT,
          message: 'Listing cannot be withdrawn',
        });
      return tx.listing.update({
        where: { id: listing.id },
        data: {
          status: 'CANCELLED',
          cancelReason: 'AUTHOR_WITHDREW',
          cancelledAt: await dbNow(tx),
        },
        select: { id: true, status: true, cancelReason: true },
      });
    });
  }

  removeByAdmin(
    auth: AuthPrincipal,
    listingId: string,
    input: AdminRemoveListingRequest,
  ) {
    return runTradeMutation(this.prisma, async (tx) => {
      await assertActiveAdmin(tx, mutationActor(auth));
      const listing = await tx.listing.findUnique({
        where: { id: listingId },
        select: { id: true, status: true },
      });
      if (!listing) return listingNotFound();
      if (!['SCHEDULED', 'LIVE'].includes(listing.status))
        throw new AppException({
          status: 409,
          code: ApiErrorCode.LISTING_NOT_OPEN,
          message: 'Listing already closed',
        });
      await tx.auditEvent.create({
        data: {
          actorUserId: auth.sub,
          targetType: 'LISTING',
          targetId: listing.id,
          action: 'ADMIN_REMOVED',
          oldStatus: listing.status,
          newStatus: 'CANCELLED',
          reason: input.reason,
        },
      });
      return tx.listing.update({
        where: { id: listing.id },
        data: {
          status: 'CANCELLED',
          cancelReason: 'ADMIN_REMOVED',
          cancelledAt: await dbNow(tx),
        },
        select: { id: true, status: true, cancelReason: true },
      });
    });
  }

  getPublicLot(publicId: string, auth?: AuthPrincipal) {
    const modes = auth ? this.guards.availability() : null;
    // All reads form one visibility snapshot, without taking the trade writers' lock.
    return this.prisma.$transaction(
      async (tx) => {
        const work = await tx.work.findFirst({
          where: { AND: [publicWorkWhere, { publicId }] },
          select: { id: true },
        });
        if (!work) throw new NotFoundException('Work not found');
        const lot = await tx.listing.findFirst({
          where: {
            workId: work.id,
            OR: [
              { status: { in: [...OPEN_LISTING_STATUSES] } },
              { orders: { some: { status: { in: ['ACTIVE', 'COMPLETED'] } } } },
            ],
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: tradeProjection,
        });
        if (!lot) return null;
        const now = await dbNow(tx);
        const viewer = auth
          ? await this.guards.describeBuyer(tx, {
              auth,
              listing: lot,
              now,
              admissionsOpen:
                modes?.[lot.type === 'AUCTION' ? 'auction' : 'fixed'] ?? false,
            })
          : null;
        return toPublicLot(lot, now, viewer);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
