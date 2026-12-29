import './commerce-legal-fixture';
import { hash } from 'argon2';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { lockTradeMutationGate } from '../../src/core/database';
import { TickService } from '../../src/core/tick/tick.service';
import { CommerceTickService } from '../../src/commerce/commerce-tick';
import {
  bidInput,
  commerceActor,
  commerceWork,
  immediateAuction,
} from './commerce-fixture';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

let database: IntegrationDatabaseContext;
let http: HttpTestApp;
let passwordHash: string;
const password = 'Synthetic-race-password-123!';
let userNo = 0;
async function signedIn(role: 'USER' | 'ADMIN' = 'USER') {
  const who = await commerceActor(database.prisma, role, passwordHash);
  const client = new HttpTestClient(
    http.baseUrl,
    'http://localhost:8081',
    `192.0.2.${++userNo}`,
  );
  expect(
    (await client.post('/auth/login', { email: who.email, password })).status,
  ).toBe(201);
  return { who, client };
}
beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  http = await createHttpTestApp(
    database.databaseUrl,
    'http://localhost:8081',
    {
      env: { COMMERCE_AUCTIONS_ENABLED: 'true' },
    },
  );
  http.app.get(TickService).onModuleDestroy();
  passwordHash = await hash(password);
});
afterAll(async () => {
  await http?.close();
  await database?.cleanup();
});

// Observe actual advisory-lock waiters, not JavaScript start times: each branch
// must exercise the specified order even on a slower CI host.
async function compete(
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
) {
  const db = database.prisma;
  let entered!: (pid: number) => void, release!: () => void;
  const gatePid = new Promise<number>((r) => (entered = r));
  const signal = new Promise<void>((r) => (release = r));
  const holder = db.$transaction(async (tx) => {
    await lockTradeMutationGate(tx);
    const [row] = await tx.$queryRaw<
      { pid: number }[]
    >`SELECT pg_backend_pid() AS pid`;
    entered(row!.pid);
    await signal;
  });
  const pid = await Promise.race([
    gatePid,
    holder.then(() => {
      throw Error('Gate released unexpectedly');
    }),
  ]);
  const pending: Promise<unknown>[] = [];
  try {
    for (const action of [first, second]) {
      pending.push(action());
      await expect
        .poll(
          async () =>
            (
              await db.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_locks waiter
        JOIN pg_locks holder USING(database,classid,objid,objsubid)
        WHERE holder.pid = ${pid} AND holder.locktype = 'advisory'
          AND holder.granted AND NOT waiter.granted`
            )[0]!.n,
          { timeout: 1800, interval: 25 },
        )
        .toBe(pending.length);
    }
  } finally {
    release();
    await Promise.allSettled([holder, ...pending]);
  }
  await holder;
  return Promise.all(pending);
}

it.each(['ban-first', 'close-first'] as const)(
  'owner hide is blocked; staff ban vs actual auction settlement: %s',
  async (order) => {
    const db = database.prisma;
    const seller = await signedIn(),
      buyer = await signedIn(),
      staff = await signedIn('ADMIN');
    const work = await commerceWork(db, seller.who);
    const sale = await seller.client.post(
      `/works/${work.id}/listings`,
      immediateAuction,
    );
    expect(sale.status).toBe(201);
    const lot = await db.listing.findFirstOrThrow({
      where: { workId: work.id },
    });
    expect(
      (await buyer.client.post(`/listings/${lot.id}/bids`, bidInput(1000)))
        .status,
    ).toBe(200);
    expect(
      (
        await seller.client.post(`/products/${work.id}/hide`, {
          expectedVersion: work.contentVersion,
        })
      ).status,
    ).toBe(409);
    const bid = await db.bid.findFirstOrThrow({ where: { listingId: lot.id } });
    // Advance the stored timeline together; never modify a server wall clock.
    await db.$transaction([
      db.$executeRaw`UPDATE bids SET created_at=created_at-interval '2 days' WHERE id=${bid.id}::uuid`,
      db.$executeRaw`UPDATE listings SET starts_at=starts_at-interval '2 days',
       ends_at=ends_at-interval '2 days', original_ends_at=original_ends_at-interval '2 days'
       WHERE id=${lot.id}::uuid`,
    ]);
    const close = () => http.app.get(CommerceTickService).settle(lot.id);
    const ban = async () =>
      (
        await staff.client.patch(`/admin/users/${seller.who.sub}/status`, {
          status: 'banned',
          reason: 'Synthetic emergency decision',
        })
      ).status;
    const banFirst = order === 'ban-first';
    expect(
      await compete(banFirst ? ban : close, banFirst ? close : ban),
    ).toEqual(banFirst ? [200, false] : [true, 200]);
    expect(await close()).toBe(false);
    expect(
      (await db.listing.findUniqueOrThrow({ where: { id: lot.id } })).status,
    ).toBe(banFirst ? 'CANCELLED' : 'ENDED');
    const orders = await db.order.findMany({ where: { listingId: lot.id } });
    expect(orders).toHaveLength(banFirst ? 0 : 1);
    if (!banFirst) {
      const [receipt] = orders;
      expect(receipt).toMatchObject({
        source: 'AUCTION_WIN',
        sourceBidId: bid.id,
        status: 'ACTIVE',
        buyerUserId: buyer.who.sub,
        sellerUserId: seller.who.sub,
        amountMinor: 1000,
        workPublicIdSnapshot: work.publicId,
        coverAssetIdSnapshot: expect.any(String),
      });
      expect(
        await db.auditEvent.count({
          where: { targetId: receipt!.id, action: 'ORDER_REVIEW_REQUIRED' },
        }),
      ).toBe(1);
    }
    expect(
      (await db.bid.findUniqueOrThrow({ where: { id: bid.id } })).voidedAt,
    ).toBeNull();
  },
);
