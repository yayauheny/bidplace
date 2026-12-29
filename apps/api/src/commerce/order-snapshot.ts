import { randomInt } from 'node:crypto';
import type { Prisma } from '@bidplace/database';
import { PublicIdService } from '../core/public-id';
import { orderConflict } from './order-state';

const publicIds = new PublicIdService();

type Source =
  | { type: 'AUCTION_WIN'; bidId: string }
  | { type: 'FIXED_PURCHASE'; key: string; comment: string | null };

/** Caller holds the trade gate and has admitted both parties. Copy original sale facts, never live contacts. */
export async function createOrderSnapshot(
  tx: Prisma.TransactionClient,
  input: {
    listingId: string;
    buyerUserId: string;
    amountMinor: number;
    now: Date;
    source: Source;
  },
) {
  const listing = await tx.listing.findUniqueOrThrow({
    where: { id: input.listingId },
    select: {
      currency: true,
      contactWindowHours: true,
      work: {
        select: {
          id: true,
          publicId: true,
          title: true,
          author: { select: { fullName: true, userId: true } },
          mediaAssets: {
            where: { kind: 'WORK_PHOTO', state: 'READY' },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            take: 1,
            select: {
              id: true,
              objects: {
                where: { variant: 'PREVIEW', tier: 'PRIVATE', state: 'READY' },
                take: 1,
                select: { id: true },
              },
            },
          },
        },
      },
    },
  });
  const work = listing.work;
  const cover = work.mediaAssets[0];
  if (
    !work.title?.trim() ||
    !work.author.fullName?.trim() ||
    !cover?.objects.length
  )
    return orderConflict('Sale snapshot is incomplete');
  const source = input.source;
  // All order creators use this gate; do not retry failed INSERTs inside a PostgreSQL transaction.
  for (let attempt = 0; attempt < 5; attempt++) {
    const publicId = publicIds.generate();
    if (
      await tx.order.findUnique({ where: { publicId }, select: { id: true } })
    )
      continue;
    return tx.order.create({
      data: {
        publicId,
        dealCode: String(randomInt(1_000_000)).padStart(6, '0'),
        workId: work.id,
        listingId: input.listingId,
        sellerUserId: work.author.userId,
        buyerUserId: input.buyerUserId,
        source: source.type,
        amountMinor: input.amountMinor,
        currency: listing.currency,
        ...(source.type === 'AUCTION_WIN'
          ? { sourceBidId: source.bidId }
          : { idempotencyKey: source.key, buyerComment: source.comment }),
        activatedAt: input.now,
        createdAt: input.now,
        contactDeadlineAt: new Date(
          +input.now + listing.contactWindowHours * 3_600_000,
        ),
        workTitleSnapshot: work.title,
        workPublicIdSnapshot: work.publicId,
        sellerNameSnapshot: work.author.fullName,
        coverAssetIdSnapshot: cover.id,
      },
    });
  }
  throw new Error('Order identifier allocation failed');
}
