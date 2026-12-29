import {
  ApiErrorCode,
  purchaseResponseSchema,
  type AdminOrderOutcomeRequest,
  type AuthPrincipal,
  type FailOrderRequest,
  type OrdersListQuery,
  type PurchaseRequest,
} from '@bidplace/contracts';
import { Prisma } from '@bidplace/database';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { assertActiveAdmin } from '../admin/admin-authorization';
import { PrismaService, runTradeMutation } from '../core/database';
import { AppException } from '../core/errors';
import { dbNow } from '../core/time';
import { CommerceGuards, loadTradeListing } from './commerce-guards';
import { toPublicLot } from './commerce.mapper';
import { olderThan } from './commerce-cursor';
import { createOrderSnapshot } from './order-snapshot';
import {
  assertOrderTransition,
  orderConflict,
  type OrderTransition,
} from './order-state';
import {
  orderCard,
  orderReviewState,
  needsOrderReview,
  orderNotFound,
  orderReceipt,
  orderSummary,
  partyWhere,
  summarySelect,
  verifiedOrderActor,
  type StoredOrder,
  type Tx,
} from './order-view';

async function assertNoCompetingSale(tx: Tx, workId: string, orderId: string) {
  const competing = await tx.work.findFirst({
    where: {
      id: workId,
      OR: [
        { listings: { some: { status: { in: ['LIVE', 'SCHEDULED'] } } } },
        {
          orders: {
            some: {
              id: { not: orderId },
              status: { in: ['ACTIVE', 'COMPLETED'] },
            },
          },
        },
      ],
    },
    select: { id: true },
  });
  if (competing) return orderConflict('A later listing or sale already exists');
}

function fixedReceipt(
  order: StoredOrder,
  listing: Prisma.ListingGetPayload<true>,
) {
  // The command receipt describes the original reservation. Later corrections or a hidden work do not rewrite it.
  return purchaseResponseSchema.parse({
    order: {
      publicId: order.publicId,
      dealCode: order.dealCode,
      status: 'ACTIVE' as const,
      source: order.source,
      amountMinor: order.amountMinor,
      currency: order.currency,
      activatedAt: order.activatedAt.toISOString(),
      contactDeadlineAt: order.contactDeadlineAt.toISOString(),
      buyerComment: order.buyerComment,
    },
    lot: toPublicLot(
      {
        ...listing,
        currency: order.currency,
        priceMinor: order.amountMinor,
        status: 'ENDED',
        orders: [{ status: 'ACTIVE' }],
      },
      order.activatedAt,
      {
        role: 'buyer',
        canCancel: false,
        isLeading: false,
        blockedReason: ApiErrorCode.LISTING_NOT_OPEN,
      },
    ),
  });
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly guards: CommerceGuards,
  ) {}

  async purchase(
    auth: AuthPrincipal,
    listingId: string,
    input: PurchaseRequest,
  ) {
    const admit = this.guards.prepareAdmission('FIXED'); // Resolve the legal pack before the gate; a replay does not create a new obligation.
    return runTradeMutation(this.prisma, async (tx) => {
      await verifiedOrderActor(tx, auth);
      const now = await dbNow(tx),
        comment = input.comment?.trim() || null;
      const replay = await tx.order.findUnique({
        where: {
          listingId_buyerUserId_idempotencyKey: {
            listingId,
            buyerUserId: auth.sub,
            idempotencyKey: input.idempotencyKey,
          },
        },
        include: { listing: true },
      });
      if (replay) {
        if (
          replay.amountMinor !== input.amountMinor ||
          replay.buyerComment !== comment
        )
          throw new AppException({
            status: 409,
            code: ApiErrorCode.IDEMPOTENCY_KEY_REUSED,
            message: 'Idempotency key was reused with a different payload',
          });
        return fixedReceipt(replay, replay.listing);
      }
      if (!admit.available) throw admit.error;
      const rulesVersion = admit.version;
      const listing = await loadTradeListing(tx, listingId);
      if (listing.type !== 'FIXED' || listing.status !== 'LIVE')
        throw new AppException({
          status: 409,
          code: ApiErrorCode.LISTING_NOT_OPEN,
          message: 'Fixed listing is not open',
        });
      await this.guards.assertBuyerEligible(tx, {
        auth,
        listing,
        now,
        rulesVersion,
      });
      if (listing.priceMinor !== input.amountMinor)
        throw new AppException({
          status: 409,
          code: ApiErrorCode.LISTING_CHANGED,
          message: 'Confirmed price does not match',
        });
      const order = await createOrderSnapshot(tx, {
        listingId,
        buyerUserId: auth.sub,
        amountMinor: listing.priceMinor,
        source: { type: 'FIXED_PURCHASE', key: input.idempotencyKey, comment },
        now,
      });
      await tx.listing.update({
        where: { id: listingId, status: 'LIVE' },
        data: { status: 'ENDED', endedAt: now },
      });
      return fixedReceipt(order, listing);
    });
  }
  get(auth: AuthPrincipal, publicId: string) {
    return this.read((tx) => orderCard(tx, auth, publicId));
  }
  receiptData(auth: AuthPrincipal, publicId: string) {
    return this.read(async (tx) => {
      await verifiedOrderActor(tx, auth);
      const order = await tx.order.findFirst({
        where: { publicId, status: 'COMPLETED', ...partyWhere(auth.sub) },
      });
      return order ? orderReceipt(order) : orderNotFound();
    });
  }
  list(auth: AuthPrincipal, query: OrdersListQuery) {
    return this.read(async (tx) => {
      await verifiedOrderActor(tx, auth);
      const party =
        query.role === 'buyer'
          ? { buyerUserId: auth.sub }
          : { sellerUserId: auth.sub };
      const limit = query.limit ?? 20;
      const cursor = query.cursor
        ? await tx.order.findFirst({
            where: { ...party, publicId: query.cursor },
            select: { id: true, createdAt: true },
          })
        : null;
      if (query.cursor && !cursor) return { orders: [], nextCursor: null };
      const rows = await tx.order.findMany({
        select: summarySelect,
        where: {
          ...party,
          status:
            query.state === 'open' ? 'ACTIVE' : { in: ['COMPLETED', 'FAILED'] },
          ...olderThan(cursor),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      return {
        orders: rows.slice(0, limit).map((o) => orderSummary(o, query.role)),
        nextCursor: rows.length > limit ? rows[limit - 1]!.publicId : null,
      };
    });
  }
  listReviews(
    auth: AuthPrincipal,
    query: { cursor?: string | undefined; limit?: number | undefined },
  ) {
    return this.read(async (tx) => {
      await verifiedOrderActor(tx, auth);
      await assertActiveAdmin(tx, {
        id: auth.sub,
        sessionVersion: auth.sessionVersion,
      });
      const limit = query.limit ?? 20;
      const cursor = query.cursor
        ? await tx.order.findUnique({
            where: { publicId: query.cursor },
            select: { id: true, contactDeadlineAt: true },
          })
        : null;
      if (query.cursor && !cursor) return { orders: [], nextCursor: null };
      // The audit marker is durable and has no polymorphic relation. EXISTS avoids duplicate
      // queue entries for repeated moderation decisions; only ACTIVE reservations need review.
      // Keep reading past a cursor that was settled while a moderator worked on the page.
      const keys = await tx.$queryRaw<{ publicId: string }[]>`
        SELECT o.public_id AS "publicId" FROM orders o
        WHERE o.status = 'ACTIVE'
          AND EXISTS (SELECT 1 FROM audit_events a WHERE a.target_type = 'ORDER'
            AND a.target_id = o.id AND a.action = 'ORDER_REVIEW_REQUIRED')
          AND ${cursor ? Prisma.sql`(o.contact_deadline_at, o.id) > (${cursor.contactDeadlineAt}, ${cursor.id}::uuid)` : Prisma.sql`TRUE`}
        ORDER BY o.contact_deadline_at ASC, o.id ASC
        LIMIT ${limit + 1}
      `;
      const rows = await tx.order.findMany({
        where: {
          publicId: { in: keys.slice(0, limit).map((k) => k.publicId) },
        },
        select: summarySelect,
        orderBy: [{ contactDeadlineAt: 'asc' }, { id: 'asc' }],
      });
      return {
        orders: rows.map((order) => orderSummary(order, 'admin')),
        nextCursor: keys.length > limit ? keys[limit - 1]!.publicId : null,
      };
    });
  }
  complete(auth: AuthPrincipal, publicId: string) {
    return this.change(auth, publicId, { to: 'COMPLETED' });
  }
  fail(auth: AuthPrincipal, publicId: string, input: FailOrderRequest) {
    return this.change(auth, publicId, {
      to: 'FAILED',
      failReason: input.reason,
    });
  }
  adminOutcome(
    auth: AuthPrincipal,
    publicId: string,
    input: AdminOrderOutcomeRequest,
  ) {
    return this.change(auth, publicId, input, input);
  }
  note(auth: AuthPrincipal, publicId: string, note: string) {
    return runTradeMutation(this.prisma, async (tx) => {
      await verifiedOrderActor(tx, auth);
      const found = await tx.order.findFirst({
        where: { publicId, ...partyWhere(auth.sub) },
        select: { id: true, sellerUserId: true },
      });
      if (!found) return orderNotFound();
      if (found.sellerUserId !== auth.sub)
        throw new ForbiddenException('Only the author can edit the note');
      await tx.order.update({
        where: { id: found.id },
        data: { sellerNote: note || null },
      });
      return orderCard(tx, auth, publicId);
    });
  }
  private read<T>(read: (tx: Tx) => Promise<T>) {
    return this.prisma.$transaction(read, { isolationLevel: 'RepeatableRead' });
  }
  private change(
    auth: AuthPrincipal,
    publicId: string,
    next: OrderTransition,
    admin?: AdminOrderOutcomeRequest,
  ) {
    return runTradeMutation(this.prisma, async (tx) => {
      await verifiedOrderActor(tx, auth);
      if (admin)
        await assertActiveAdmin(tx, {
          id: auth.sub,
          sessionVersion: auth.sessionVersion,
        });
      const order = await tx.order.findFirst({
        where: { publicId, ...(admin ? {} : partyWhere(auth.sub)) },
        include: orderReviewState,
      });
      if (!order) return orderNotFound();
      const actor = admin
        ? 'admin'
        : order.sellerUserId === auth.sub
          ? 'seller'
          : 'buyer';
      const now = await dbNow(tx),
        failReason = next.to === 'FAILED' ? next.failReason : null,
        faultSide = admin?.to === 'FAILED' ? (admin.faultSide ?? null) : null;
      const same =
        order.status === next.to &&
        order.failReason === failReason &&
        order.faultSide === faultSide;
      // A replay of the same participant action is harmless, but must pass the same actor-specific permissions.
      assertOrderTransition(
        same ? { ...order, status: 'ACTIVE' } : order,
        actor,
        next,
        now,
      );
      if (same) return orderCard(tx, auth, publicId);
      if (
        admin &&
        (admin.expectedStatus !== order.status ||
          (order.status === 'FAILED' &&
            (admin.expectedFailure?.reason !== order.failReason ||
              admin.expectedFailure?.faultSide !== order.faultSide)))
      )
        return orderConflict('Order changed since it was reviewed');
      if (!admin && (await needsOrderReview(tx, order)))
        return orderConflict('An administrator must review this order');
      if (next.to === 'COMPLETED' && order.status === 'FAILED')
        await assertNoCompetingSale(tx, order.workId, order.id);
      await tx.order.update({
        where: { id: order.id, status: order.status },
        data: {
          status: next.to,
          failReason,
          faultSide,
          completedAt: next.to === 'COMPLETED' ? now : null,
          failedAt: next.to === 'FAILED' ? (order.failedAt ?? now) : null,
        },
      });
      if (admin)
        await tx.auditEvent.create({
          data: {
            actorUserId: auth.sub,
            targetType: 'ORDER',
            targetId: order.id,
            action: 'ORDER_OUTCOME',
            createdAt: now,
            oldStatus: [order.status, order.failReason, order.faultSide]
              .filter(Boolean)
              .join(':'),
            newStatus: [next.to, failReason, faultSide]
              .filter(Boolean)
              .join(':'),
            reason: admin.reason,
          },
        });
      return orderCard(tx, auth, publicId);
    });
  }
}
