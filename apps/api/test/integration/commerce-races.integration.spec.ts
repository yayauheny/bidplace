import './commerce-legal-fixture';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ApiErrorCode } from '@bidplace/contracts';
import type { PrismaClient, Prisma } from '@bidplace/database';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { lockTradeMutationGate } from '../../src/core/database';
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
import { commerceServices } from './commerce-test-services';
let ctx: IntegrationDatabaseContext;
beforeAll(async () => {
  ctx = await createIntegrationDatabaseContext();
});
afterAll(async () => ctx?.cleanup());

describe('real database lock / trade contention', () => {
  it('accepts one of 50 competing first-price bids and allows two unrelated authors to publish while they race', async () => {
    const db = ctx.prisma;
    type Timing = { start: number; wait?: number; acquired?: number };
    const traces = new AsyncLocalStorage<Timing>();
    const waits: number[] = [],
      holds: number[] = [],
      total: number[] = [];
    // Keep a trace local to each interactive transaction, including rollbacks.
    // AsyncLocalStorage inside Prisma client extensions can lose per-request
    // context at the query engine boundary, so instrument the client boundary.
    const traced = {
      $transaction: (
        fn: (tx: Prisma.TransactionClient) => Promise<unknown>,
        options: object,
      ) => {
        const trace = traces.getStore();
        return db.$transaction(
          (tx) =>
            fn(
              new Proxy(tx, {
                get(target, prop, receiver) {
                  if (prop !== '$executeRaw')
                    return Reflect.get(target, prop, receiver);
                  return async (...args: Parameters<typeof tx.$executeRaw>) => {
                    const before = performance.now(),
                      value = await target.$executeRaw(...args);
                    const first = args[0];
                    const sql = Array.isArray(first)
                      ? first.join(' ')
                      : 'sql' in first
                        ? first.sql
                        : '';
                    if (trace && sql.includes('pg_advisory_xact_lock')) {
                      trace.acquired = performance.now();
                      trace.wait = trace.acquired - before;
                    }
                    return value;
                  };
                },
              }),
            ),
          options,
        );
      },
    };
    const { listings, bids } = commerceServices(
      traced as unknown as PrismaClient,
    );
    const owner = await commerceActor(db),
      work = await commerceWork(db, owner),
      lot = await listings.create(owner, work.id, immediateAuction);
    const buyers = await Promise.all(
      Array.from({ length: 50 }, () => commerceActor(db)),
    );
    const competing = await Promise.all([commerceActor(db), commerceActor(db)]);
    const other = await Promise.all(competing.map((o) => commerceWork(db, o)));
    const measure = <T>(fn: () => Promise<T>) =>
      traces.run({ start: performance.now() }, async () => {
        try {
          return await fn();
        } finally {
          const t = traces.getStore()!,
            end = performance.now();
          total.push(end - t.start);
          if (t.acquired !== undefined && t.wait !== undefined) {
            waits.push(t.wait);
            holds.push(end - t.acquired);
          }
        }
      });
    const [results, newLots] = await Promise.all([
      Promise.allSettled(
        buyers.map((a) =>
          measure(() => bids.placeBid(a, lot.id, bidInput(1000))),
        ),
      ),
      Promise.all(
        competing.map((o, i) =>
          measure(() => listings.create(o, other[i]!.id, immediateAuction)),
        ),
      ),
    ]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const errors = results.flatMap((x) =>
      x.status === 'rejected' ? [x.reason.apiCode] : [],
    );
    expect(new Set(errors)).toEqual(new Set([ApiErrorCode.BID_TOO_LOW]));
    expect(newLots).toHaveLength(2);
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(1);
    expect(
      await db.listing.findUniqueOrThrow({ where: { id: lot.id } }),
    ).toMatchObject({ bidCount: 1, currentPriceMinor: 1000 });
    const p95 = (xs: number[]) =>
      Math.round(
        xs.sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1] ?? 0,
      );
    console.info('commerce 50 competing bids + 2 unrelated listings', {
      measured: holds.length,
      p95GateWaitMs: p95(waits),
      p95PostAcquireToResponseMs: p95(holds),
      p95CallMs: p95(total),
    });
    expect(holds.length).toBe(52);
  });
  it('one buyer cannot lead four different works concurrently and an expired-but-unclosed leader still consumes a slot', async () => {
    const db = ctx.prisma,
      { listings, bids, closing } = commerceServices(db);
    const owner = await commerceActor(db),
      buyer = await commerceActor(db);
    const lots: { id: string }[] = [];
    for (let i = 0; i < 4; i++)
      lots.push(
        await listings.create(
          owner,
          (await commerceWork(db, owner)).id,
          immediateAuction,
        ),
      );
    const attempts = await Promise.allSettled(
      lots.map((l) => bids.placeBid(buyer, l.id, bidInput(1000))),
    );
    expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(3);
    const idx = attempts.findIndex((x) => x.status === 'rejected');
    expect(attempts[idx]).toMatchObject({
      reason: { apiCode: ApiErrorCode.BUYER_ORDER_LIMIT },
    });
    const expired = lots[idx === 0 ? 1 : 0]!;
    await db.listing.update({
      where: { id: expired.id },
      data: {
        startsAt: new Date(Date.now() - 86400000),
        endsAt: new Date(Date.now() - 100),
        originalEndsAt: new Date(Date.now() - 100),
      },
    });
    const retry = () => bids.placeBid(buyer, lots[idx]!.id, bidInput(1000));
    await expect(retry()).rejects.toMatchObject({
      apiCode: ApiErrorCode.BUYER_ORDER_LIMIT,
    });
    await closing.settle(expired.id);
    await expect(retry()).rejects.toMatchObject({
      apiCode: ApiErrorCode.BUYER_ORDER_LIMIT,
    });
  });
  it('a delayed bid reads the clock after the common gate; close with no bids wins over the expired attempt', async () => {
    const db = ctx.prisma,
      { listings, bids, closing } = commerceServices(db);
    const owner = await commerceActor(db),
      buyer = await commerceActor(db),
      work = await commerceWork(db, owner),
      lot = await listings.create(owner, work.id, immediateAuction);
    let held!: () => void;
    const entered = new Promise<void>((r) => (held = r));
    const waiter = db.$transaction(async (tx) => {
      await lockTradeMutationGate(tx);
      await tx.$executeRaw`UPDATE listings SET starts_at=clock_timestamp()-interval '2 days', ends_at=clock_timestamp()+interval '200 ms',original_ends_at=clock_timestamp()+interval '180 ms' WHERE id=${lot.id}::uuid`;
      held();
      await tx.$executeRaw`SELECT pg_sleep(0.35)`;
    });
    await entered;
    const attempt = bids.placeBid(buyer, lot.id, bidInput(1000));
    const result = await Promise.allSettled([
      waiter,
      attempt,
      closing.settle(lot.id),
    ]);
    expect(result[0]?.status).toBe('fulfilled');
    expect(result[1]).toMatchObject({
      status: 'rejected',
      reason: { apiCode: ApiErrorCode.LISTING_NOT_OPEN },
    });
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: lot.id } })).status,
    ).toBe('ENDED');
    expect(await db.order.count({ where: { listingId: lot.id } })).toBe(0);
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(0);
  });
});

it('committed last-minute bid moves the authoritative deadline before a competing close can settle it', async () => {
  const db = ctx.prisma,
    { listings, bids, closing } = commerceServices(db);
  const owner = await commerceActor(db),
    buyer = await commerceActor(db),
    lot = await listings.create(
      owner,
      (await commerceWork(db, owner)).id,
      immediateAuction,
    );
  await db.$executeRaw`UPDATE listings SET starts_at=clock_timestamp()-interval '2 days', ends_at=clock_timestamp()+interval '15 seconds', original_ends_at=clock_timestamp()+interval '15 seconds' WHERE id=${lot.id}::uuid`;
  const result = await bids.placeBid(buyer, lot.id, bidInput(1000));
  const deadline =
    +new Date(result.lot.endsAt!) - +new Date(result.bid.createdAt);
  expect(deadline).toBe(60_000);
  expect(await closing.settle(lot.id)).toBe(false);
  expect(await db.order.count({ where: { listingId: lot.id } })).toBe(0);
});
