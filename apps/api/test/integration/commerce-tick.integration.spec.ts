import './commerce-legal-fixture';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';
import {
  commerceActor,
  commerceWork,
  immediateAuction,
  bidInput,
} from './commerce-fixture';
import { createHttpTestApp } from './http-test-app';
import { TickService } from '../../src/core/tick/tick.service';
import { CommerceTickService } from '../../src/commerce/commerce-tick';
import { MediaObjectStore } from '../../src/core/media/media-object-store';
import { commerceServices } from './commerce-test-services';
let ctx: IntegrationDatabaseContext;
beforeAll(async () => {
  ctx = await createIntegrationDatabaseContext();
});
afterAll(async () => ctx?.cleanup());
async function expire(id: string, status: 'LIVE' | 'SCHEDULED' = 'LIVE') {
  await ctx.prisma.listing.update({
    where: { id },
    data: {
      status,
      startsAt: new Date(Date.now() - 2 * 86400000),
      endsAt: new Date(Date.now() - 1000),
      originalEndsAt: new Date(Date.now() - 1000),
    },
  });
}
describe('settle accepted promises once', () => {
  it('creates exactly one snapshot from the winning fact, even after edition/switch/temporary buyer hold changed', async () => {
    const db = ctx.prisma,
      { listings, bids } = commerceServices(db),
      closing = commerceServices(db, false).closing;
    const owner = await commerceActor(db),
      a = await commerceActor(db),
      b = await commerceActor(db),
      work = await commerceWork(db, owner);
    const lot = await listings.create(owner, work.id, immediateAuction);
    await bids.placeBid(a, lot.id, bidInput(1000));
    const win = await bids.placeBid(b, lot.id, bidInput(1100));
    await db.user.update({
      where: { id: b.sub },
      data: { tradeBlockedAt: new Date(), tradeBlockReason: 'temporary hold' },
    });
    await db.legalAcceptance.updateMany({
      where: { userId: b.sub },
      data: { documentVersion: 'previously-accepted-edition' },
    });
    await expire(lot.id);
    expect(
      (
        await Promise.all([closing.settle(lot.id), closing.settle(lot.id)])
      ).sort(),
    ).toEqual([false, true]);
    expect(await closing.runDue(Date.now() + 5000)).toBe(0);
    const orders = await db.order.findMany({ where: { listingId: lot.id } });
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      status: 'ACTIVE',
      buyerUserId: b.sub,
      sellerUserId: owner.sub,
      sourceBidId: win.bid.id,
      workPublicIdSnapshot: work.publicId,
      amountMinor: 1100,
    });
    expect(orders[0]?.coverAssetIdSnapshot).toBeTruthy();
    await expect(listings.getPublicLot(work.publicId)).resolves.toMatchObject({
      mark: 'RESERVED',
    });
  });
  it('settles due auctions and progresses slow media cleanup on consecutive ticks without visitors', async () => {
    const db = ctx.prisma;
    const { listings, bids } = commerceServices(db);
    const seller = await commerceActor(db);
    const buyer = await commerceActor(db);
    const work = await commerceWork(db, seller);
    const lot = await listings.create(seller, work.id, immediateAuction);
    const win = await bids.placeBid(buyer, lot.id, bidInput(1000));
    const secondWork = await commerceWork(db, seller);
    const secondLot = await listings.create(
      seller,
      secondWork.id,
      immediateAuction,
    );
    await expire(lot.id);
    await expire(secondLot.id);

    // Independent private avatar/work previews: a slow deletion per tick.
    const otherWork = await commerceWork(db, await commerceActor(db));
    const previews = await db.mediaObject.updateManyAndReturn({
      where: { asset: { authorId: otherWork.authorId }, tier: 'PRIVATE' },
      data: { state: 'DELETE_PENDING' },
      select: { id: true },
    });
    expect(previews).toHaveLength(2);
    const cleanup = await db.mediaJob.createManyAndReturn({
      data: previews.map(({ id }) => ({
        objectId: id,
        action: 'CLEANUP' as const,
        generation: 0,
        dedupeKey: id,
      })),
      select: { id: true },
    });
    const http = await createHttpTestApp(ctx.databaseUrl);
    const tick = http.app.get(TickService);
    tick.onModuleDestroy(); // Drive the same scheduler as cron, without HTTP traffic or timer races.
    const store = http.app.get(MediaObjectStore);
    const heartbeat = await tick.lastSucceededAt();
    vi.useFakeTimers({ toFake: ['Date'] });
    let tickStarted = Date.now();
    const closing = http.app.get(CommerceTickService);
    const settle = closing.settle.bind(closing);
    const slowTrade = vi
      .spyOn(closing, 'settle')
      .mockImplementation(async (id) => {
        const result = await settle(id);
        vi.setSystemTime(Date.now() + 10_000);
        return result;
      });
    const slowMedia = vi.spyOn(store, 'delete').mockImplementation(async () => {
      vi.setSystemTime(tickStarted + 20_000);
    });
    try {
      for (let i = 0; i < 2; i++) {
        tickStarted = Date.now();
        const result = await tick.run();
        expect(result.completed).toBe(false);
        expect(result.jobs).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              name: 'commerce.settle',
              processed: 1,
              failed: false,
            }),
            expect.objectContaining({
              name: 'media',
              processed: 1,
              failed: false,
            }),
          ]),
        );
      }
      expect(await tick.lastSucceededAt()).toEqual(heartbeat);
      expect(
        await db.mediaJob.count({
          where: { id: { in: cleanup.map(({ id }) => id) }, state: 'DONE' },
        }),
      ).toBe(2);
      expect(
        await db.listing.findUniqueOrThrow({ where: { id: lot.id } }),
      ).toMatchObject({ status: 'ENDED' });
      expect(
        await db.order.findMany({
          where: { listingId: lot.id },
          select: { sourceBidId: true, buyerUserId: true },
        }),
      ).toEqual([{ sourceBidId: win.bid.id, buyerUserId: buyer.sub }]);
    } finally {
      slowMedia.mockRestore();
      slowTrade.mockRestore();
      vi.useRealTimers();
      await http.close();
    }
  });
  it('activates a due scheduled auction; atomically closes a missed entire auction with zero bids and without an order', async () => {
    const db = ctx.prisma,
      { listings, closing } = commerceServices(db),
      owner = await commerceActor(db),
      work = await commerceWork(db, owner);
    const lot = await listings.create(owner, work.id, immediateAuction);
    await db.listing.update({
      where: { id: lot.id },
      data: { status: 'SCHEDULED' },
    });
    expect(await closing.runDue(Date.now() + 5000)).toBe(1);
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: lot.id } })).status,
    ).toBe('LIVE');
    await expire(lot.id, 'SCHEDULED');
    expect(await closing.runDue(Date.now() + 5000)).toBe(1);
    expect(await db.order.count({ where: { listingId: lot.id } })).toBe(0);
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: lot.id } })).status,
    ).toBe('ENDED');
  });
  it('never creates a new order if work or author visibility no longer allows the sale', async () => {
    const db = ctx.prisma,
      { listings, closing, bids } = commerceServices(db),
      owner = await commerceActor(db),
      buyer = await commerceActor(db),
      work = await commerceWork(db, owner);
    const lot = await listings.create(owner, work.id, immediateAuction);
    await bids.placeBid(buyer, lot.id, bidInput(1000));
    await db.user.update({
      where: { id: owner.sub },
      data: { status: 'BANNED' },
    });
    await expire(lot.id);
    expect(await closing.settle(lot.id)).toBe(true);
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: lot.id } })).status,
    ).toBe('CANCELLED');
    expect(await db.order.count({ where: { listingId: lot.id } })).toBe(0);
    expect(
      await db.auditEvent.count({
        where: { targetId: lot.id, action: 'TRADE_VISIBILITY_REVOKED' },
      }),
    ).toBe(1);
  });
});

it('continues past the first due page after a single lot fails, without reporting the tick healthy', async () => {
  const db = ctx.prisma,
    { closing } = commerceServices(db),
    owner = await commerceActor(db);
  const anchor = await commerceWork(db, owner);
  const works = await db.work.createManyAndReturn({
    data: Array.from({ length: 51 }, () => ({
      authorId: anchor.authorId,
      title: 'Pending work',
      publicId: randomUUID().replaceAll('-', '').slice(0, 11),
    })),
    select: { id: true },
  });
  const end = new Date(Date.now() - 86400_000),
    start = new Date(+end - 86400_000);
  const rows = await db.listing.createManyAndReturn({
    data: works.map((w) => ({
      workId: w.id,
      type: 'AUCTION',
      status: 'LIVE',
      currency: 'BYN',
      priceMinor: 1000,
      currentPriceMinor: 1000,
      stepRuleVersion: 'BYN_V1',
      startsAt: start,
      endsAt: end,
      originalEndsAt: end,
    })),
    select: { id: true },
  });
  const first = rows.map((r) => r.id).sort()[0]!,
    settle = closing.settle.bind(closing);
  let failed = 0;
  closing.settle = async (id) => {
    if (id === first) {
      failed++;
      throw new Error('test: individual row unavailable');
    }
    return settle(id);
  };
  await expect(closing.runDue(Date.now() + 60_000)).rejects.toThrow(
    'settlement incomplete',
  );
  expect(failed).toBe(1);
  expect(
    await db.listing.count({
      where: { id: { in: rows.map((r) => r.id) }, status: 'CANCELLED' },
    }),
  ).toBe(50);
});
