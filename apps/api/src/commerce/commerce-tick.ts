import { Prisma } from '@bidplace/database';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService, runTradeMutation } from '../core/database';
import { TickService } from '../core/tick/tick.service';
import { dbNow } from '../core/time';
import { publicWorkWhere } from '../products/public-visibility';
import { bestBidOrder } from './commerce-guards';
import { createOrderSnapshot } from './order-snapshot';

const PAGE = 50;
@Injectable()
export class CommerceTickService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tick: TickService,
  ) {}
  onModuleInit() {
    this.tick.register({
      name: 'commerce.settle',
      window: 'first-half',
      run: (_now, { deadline }) => this.runDue(deadline),
    });
  }

  async runDue(deadline: number) {
    let processed = 0,
      failed = false;
    // Preserve database precision, not a millisecond-rounded JS Date cursor.
    let cursor: { id: string; dueAt: string } | undefined;
    while (Date.now() < deadline) {
      const afterStart = cursor
        ? Prisma.sql`AND (starts_at,id)>(${cursor.dueAt}::timestamptz,${cursor.id}::uuid)`
        : Prisma.empty;
      const afterEnd = cursor
        ? Prisma.sql`AND (ends_at,id)>(${cursor.dueAt}::timestamptz,${cursor.id}::uuid)`
        : Prisma.empty;
      const due: { id: string; dueAt: string }[] = await this.prisma.$queryRaw`
        SELECT id, due::text AS "dueAt" FROM (
          (SELECT id, starts_at AS due FROM listings WHERE status='SCHEDULED' AND starts_at<=statement_timestamp() ${afterStart} ORDER BY starts_at,id LIMIT ${PAGE})
          UNION ALL
          (SELECT id, ends_at AS due FROM listings WHERE status='LIVE' AND type='AUCTION' AND ends_at<=statement_timestamp() ${afterEnd} ORDER BY ends_at,id LIMIT ${PAGE})
        ) jobs ORDER BY due,id LIMIT ${PAGE}`;
      for (const row of due) {
        if (Date.now() >= deadline) break;
        cursor = row;
        try {
          if (await this.settle(row.id)) processed++;
        } catch {
          failed = true;
        } // continue past this lot; next tick can retry it
      }
      if (due.length < PAGE) break;
    }
    if (failed) throw new Error('Auction settlement incomplete');
    return processed;
  }

  settle(id: string): Promise<boolean> {
    return runTradeMutation(this.prisma, async (tx) => {
      const now = await dbNow(tx);
      const lot = await tx.listing.findUnique({
        where: { id },
        select: {
          id: true,
          workId: true,
          type: true,
          status: true,
          startsAt: true,
          endsAt: true,
        },
      });
      if (
        !lot ||
        (lot.status !== 'LIVE' && lot.status !== 'SCHEDULED') ||
        lot.startsAt > now
      )
        return false;
      const expired =
        lot.type === 'AUCTION' && lot.endsAt !== null && lot.endsAt <= now;
      if (!expired && lot.status === 'LIVE') return false;
      const visible = await tx.work.findFirst({
        where: { AND: [publicWorkWhere, { id: lot.workId }] },
        select: { id: true },
      });
      if (!visible) {
        // Normal moderation already cancels under this gate. A stale background
        // proposal has no authority to open/reward an unavailable work.
        await tx.listing.update({
          where: { id },
          data: {
            status: 'CANCELLED',
            cancelledAt: now,
            cancelReason: 'ADMIN_REMOVED',
          },
        });
        await tx.auditEvent.create({
          data: {
            targetType: 'LISTING',
            targetId: id,
            action: 'TRADE_VISIBILITY_REVOKED',
            oldStatus: lot.status,
            newStatus: 'CANCELLED',
            reason: 'Work no longer eligible for sale',
          },
        });
        return true;
      }
      if (!expired) {
        await tx.listing.update({ where: { id }, data: { status: 'LIVE' } });
        return true;
      }
      // Settle accepted commitments, even if admission is later paused or the
      // published rules change. A temporary buying hold does not void a valid bid.
      const winner = await tx.bid.findFirst({
        where: {
          listingId: id,
          voidedAt: null,
          bidder: {
            status: 'ACTIVE',
            role: 'USER',
            emailVerifiedAt: { not: null },
          },
        },
        orderBy: bestBidOrder,
        select: { id: true, bidderUserId: true, amountMinor: true },
      });
      if (winner)
        await createOrderSnapshot(tx, {
          listingId: id,
          buyerUserId: winner.bidderUserId,
          amountMinor: winner.amountMinor,
          now,
          source: { type: 'AUCTION_WIN', bidId: winner.id },
        });
      await tx.listing.update({
        where: { id },
        data: { status: 'ENDED', endedAt: now },
      });
      return true;
    });
  }
}
