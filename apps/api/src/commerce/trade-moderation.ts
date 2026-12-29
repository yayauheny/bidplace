import { COMMERCE_LIMITS } from '@bidplace/contracts';
import { Prisma } from '@bidplace/database';

import { reservationCounts } from './reservation-counts';

type ModerationScope =
  | { workId: string }
  | { authorId: string }
  | { userId: string };

/**
 * Called inside the moderation owner's trade-gated transaction. An emergency
 * restriction cancels open sales, not completed facts or existing reservations.
 * One audited database operation per effect, independent of portfolio size.
 */
export async function restrictTrade(
  tx: Prisma.TransactionClient,
  actorId: string,
  scope: ModerationScope,
  reason: string,
): Promise<void> {
  const works =
    'workId' in scope
      ? Prisma.sql`w.id = ${scope.workId}::uuid`
      : 'authorId' in scope
        ? Prisma.sql`w.author_id = ${scope.authorId}::uuid`
        : Prisma.sql`a.user_id = ${scope.userId}::uuid`;
  await tx.$executeRaw`
    WITH affected AS (
      SELECT l.id, l.status FROM listings l
      JOIN works w ON w.id = l.work_id JOIN authors a ON a.id = w.author_id
      WHERE l.status IN ('LIVE','SCHEDULED') AND ${works}
    ), cancelled AS (
      UPDATE listings l SET status = 'CANCELLED', cancel_reason = 'ADMIN_REMOVED',
        cancelled_at = clock_timestamp()
      FROM affected f WHERE l.id = f.id RETURNING l.id, f.status AS old_status
    )
    INSERT INTO audit_events (actor_user_id,target_type,target_id,action,old_status,new_status,reason)
    SELECT ${actorId}::uuid,'LISTING',id,'LISTING_CANCELLED',old_status::text,'CANCELLED',${reason}
    FROM cancelled`;

  const orders =
    'userId' in scope
      ? Prisma.sql`(o.buyer_user_id = ${scope.userId}::uuid OR o.seller_user_id = ${scope.userId}::uuid)`
      : works;
  await tx.$executeRaw`
    INSERT INTO audit_events (actor_user_id,target_type,target_id,action,reason)
    SELECT ${actorId}::uuid,'ORDER',o.id,'ORDER_REVIEW_REQUIRED',${reason}
    FROM orders o JOIN works w ON w.id = o.work_id
    WHERE o.status = 'ACTIVE' AND ${orders}`;

  if ('userId' in scope) await voidOpenBids(tx, actorId, scope.userId, reason);
}

/** Voided bids remain evidence. A hold is not a ban and never enters here. */
async function voidOpenBids(
  tx: Prisma.TransactionClient,
  actorId: string,
  userId: string,
  reason: string,
) {
  // Data-modifying CTEs share one statement snapshot: explicitly exclude this user
  // from the standings rather than relying on seeing the just-written voided_at.
  const promoted = await tx.$queryRaw<{ buyerId: string }[]>`
    WITH voided AS (
      UPDATE bids b SET voided_at = clock_timestamp(), void_reason = 'ACCOUNT_BANNED'
      FROM listings l WHERE l.id = b.listing_id AND l.type = 'AUCTION' AND l.status IN ('LIVE','SCHEDULED')
        AND b.bidder_user_id = ${userId}::uuid AND b.voided_at IS NULL
      RETURNING b.listing_id, b.amount_minor = l.current_price_minor AS was_top
    ), affected AS (
      SELECT listing_id, bool_or(was_top) AS had_lead FROM voided GROUP BY listing_id
    ), standing AS (
      SELECT DISTINCT ON (a.listing_id) a.listing_id, a.had_lead, b.bidder_user_id AS leader,
        b.amount_minor AS price, (count(b.id) OVER (PARTITION BY a.listing_id))::int AS count
      FROM affected a LEFT JOIN bids b ON b.listing_id = a.listing_id
        AND b.voided_at IS NULL AND b.bidder_user_id <> ${userId}::uuid
      ORDER BY a.listing_id,b.amount_minor DESC,b.created_at,b.id
    ), updated AS (
      UPDATE listings l SET bid_count = s.count, current_price_minor = coalesce(s.price,l.price_minor)
      FROM standing s WHERE l.id = s.listing_id RETURNING l.id, s.leader, s.had_lead
    ), audited AS (
      INSERT INTO audit_events (actor_user_id,target_type,target_id,action,reason)
      SELECT ${actorId}::uuid,'LISTING',id,'BIDS_VOIDED',${reason} FROM updated
    )
    SELECT DISTINCT leader AS "buyerId" FROM updated WHERE had_lead AND leader IS NOT NULL`;
  if (!promoted.length) return;
  const counts = await reservationCounts(
    tx,
    promoted.map((row) => row.buyerId),
  );
  const overLimit = counts.filter(
    (row) => row.count > COMMERCE_LIMITS.buyerActiveOrders,
  );
  if (overLimit.length)
    await tx.auditEvent.createMany({
      data: overLimit.map(({ buyerId }) => ({
        actorUserId: actorId,
        targetType: 'USER',
        targetId: buyerId,
        action: 'BUYER_CAP_REVIEW_REQUIRED',
        reason:
          'Existing bids restored above reservation limit; review without voiding a valid bid.',
      })),
    });
}
