import { Prisma } from '@bidplace/database';

/** Active orders and live leadership slots. Time alone never releases a reservation. */
export async function reservationCounts(
  tx: Prisma.TransactionClient,
  buyerIds: string[],
): Promise<Array<{ buyerId: string; count: number }>> {
  if (!buyerIds.length) return [];
  return tx.$queryRaw`
    WITH requested AS (SELECT DISTINCT unnest(ARRAY[${Prisma.join(buyerIds)}]::uuid[]) AS id),
    candidate_lots AS (
      SELECT DISTINCT b.listing_id FROM bids b JOIN requested r ON r.id = b.bidder_user_id
      JOIN listings l ON l.id = b.listing_id AND l.type = 'AUCTION' AND l.status IN ('LIVE','SCHEDULED')
      WHERE b.voided_at IS NULL
    ), leaders AS (
      SELECT top.bidder_user_id AS id FROM candidate_lots c CROSS JOIN LATERAL
        (SELECT bidder_user_id FROM bids b WHERE b.listing_id = c.listing_id AND b.voided_at IS NULL
         ORDER BY amount_minor DESC, created_at, id LIMIT 1) top
    ), occupied AS (
      SELECT o.buyer_user_id AS id FROM orders o JOIN requested r ON r.id = o.buyer_user_id WHERE o.status = 'ACTIVE'
      UNION ALL SELECT id FROM leaders
    )
    SELECT r.id AS "buyerId", count(s.id)::int AS count FROM requested r
    LEFT JOIN occupied s ON s.id = r.id GROUP BY r.id`;
}
