import { randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TickService } from '../../src/core/tick/tick.service';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

let db: IntegrationDatabaseContext;
let http: HttpTestApp;
let admin: HttpTestClient;
let passwordHash: string;
const password = 'Synthetic-password-123!';
const publicId = () => randomUUID().replaceAll('-', '').slice(0, 11);
async function account(role: 'USER' | 'ADMIN' = 'USER') {
  return db.prisma.user.create({
    data: {
      email: `${randomUUID()}@commerce-moderation.test`,
      slug: `u${publicId()}`,
      passwordHash,
      role,
      emailVerifiedAt: new Date(),
      contactPhone: '+375291234567',
    },
  });
}
let nextIp = 1;
async function signIn(user: { email: string }) {
  const c = new HttpTestClient(
    http.baseUrl,
    'http://localhost:8081',
    `192.0.2.${nextIp++}`,
  );
  expect(
    (await c.post('/auth/login', { email: user.email, password })).status,
  ).toBe(201);
  return c;
}
async function author() {
  const user = await account();
  const entity = await db.prisma.author.create({
    data: {
      userId: user.id,
      fullName: 'Maker',
      country: 'BY',
      bio: 'Studio',
      discipline: 'Ceramics',
      status: 'APPROVED',
      publishedAt: new Date(),
    },
  });
  return { user, entity };
}
async function work(authorId: string) {
  const category = await db.prisma.category.findFirstOrThrow();
  return db.prisma.work.create({
    data: {
      authorId,
      categoryId: category.id,
      publicId: publicId(),
      title: 'Fixture work',
      status: 'APPROVED',
      publishedAt: new Date(),
    },
  });
}
async function auction(
  authorId: string,
  amounts: Array<[string, number]>,
  status: 'LIVE' | 'ENDED' | 'SCHEDULED' = 'LIVE',
) {
  const w = await work(authorId);
  const now = Date.now();
  const startsAt = new Date(
    now + (status === 'SCHEDULED' ? 3600_000 : -2 * 3600_000),
  );
  const endsAt = new Date(
    startsAt.getTime() + (status === 'ENDED' ? 3600_000 : 24 * 3600_000),
  );
  const listing = await db.prisma.listing.create({
    data: {
      workId: w.id,
      type: 'AUCTION',
      status,
      priceMinor: 100,
      currency: 'BYN',
      startsAt,
      endsAt,
      originalEndsAt: endsAt,
      ...(status === 'ENDED' ? { endedAt: endsAt } : {}),
      stepRuleVersion: 'BYN_V1',
      currentPriceMinor: Math.max(100, ...amounts.map(([, v]) => v)),
      bidCount: amounts.length,
    },
  });
  await db.prisma.bid.createMany({
    data: amounts.map(([bidderUserId, amountMinor]) => ({
      listingId: listing.id,
      bidderUserId,
      amountMinor,
      idempotencyKey: randomUUID(),
    })),
  });
  return { w, listing };
}
async function activeOrder(
  seller: Awaited<ReturnType<typeof author>>,
  buyerUserId: string,
) {
  const w = await work(seller.entity.id);
  const listing = await db.prisma.listing.create({
    data: {
      workId: w.id,
      type: 'FIXED',
      status: 'ENDED',
      priceMinor: 500,
      currency: 'BYN',
      startsAt: new Date(),
      endedAt: new Date(),
    },
  });
  return db.prisma.order.create({
    data: {
      publicId: publicId(),
      dealCode: '123456',
      listingId: listing.id,
      workId: w.id,
      sellerUserId: seller.user.id,
      buyerUserId,
      source: 'FIXED_PURCHASE',
      amountMinor: 500,
      currency: 'BYN',
      contactDeadlineAt: new Date(Date.now() + 3600_000),
      idempotencyKey: randomUUID(),
      workTitleSnapshot: 'Original work',
      workPublicIdSnapshot: w.publicId,
      sellerNameSnapshot: 'Original author',
    },
  });
}
beforeAll(async () => {
  db = await createIntegrationDatabaseContext();
  passwordHash = await hash(password);
  http = await createHttpTestApp(db.databaseUrl);
  http.app.get(TickService).onModuleDestroy();
  admin = await signIn(await account('ADMIN'));
}, 60_000);
afterAll(async () => {
  await http?.close();
  await db?.cleanup();
});

describe('trading effects of real moderation actions', () => {
  it('only a ban voids unfinished bids; restores the former leader, preserves historical results and flags over-cap exposure', async () => {
    const seller = await author(),
      banned = await account(),
      restored = await account();
    for (let i = 0; i < 3; i++)
      await auction(seller.entity.id, [[restored.id, 150]]);
    const contested = await auction(seller.entity.id, [
      [restored.id, 150],
      [banned.id, 200],
    ]);
    const sole = await auction(seller.entity.id, [[banned.id, 350]]);
    const ended = await auction(seller.entity.id, [[banned.id, 200]], 'ENDED');
    const order = await activeOrder(seller, banned.id);
    const userRoute = `/admin/users/${banned.id}`;
    expect(
      (
        await admin.patch(userRoute + '/trade-block', {
          blocked: true,
          reason: 'Review',
        })
      ).status,
    ).toBe(200);
    expect(
      await db.prisma.bid.count({
        where: { bidderUserId: banned.id, voidedAt: { not: null } },
      }),
    ).toBe(0);
    const ban = () =>
      admin.patch(userRoute + '/status', {
        status: 'banned',
        reason: 'Confirmed abuse',
      });
    expect((await ban()).status).toBe(200);
    expect((await ban()).status).toBe(200);
    const bids = await db.prisma.bid.findMany({
      where: { bidderUserId: banned.id },
    });
    expect(bids).toHaveLength(3);
    expect(
      bids
        .filter((b) => b.voidReason === 'ACCOUNT_BANNED' && b.voidedAt !== null)
        .map((b) => b.listingId)
        .sort(),
    ).toEqual([contested.listing.id, sole.listing.id].sort());
    expect(bids.find((b) => b.listingId === ended.listing.id)).toMatchObject({
      voidReason: null,
      voidedAt: null,
    });
    expect(
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: contested.listing.id },
      }),
    ).toMatchObject({ status: 'LIVE', currentPriceMinor: 150, bidCount: 1 });
    expect(
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: sole.listing.id },
      }),
    ).toMatchObject({ status: 'LIVE', currentPriceMinor: 100, bidCount: 0 });
    expect(
      await db.prisma.auditEvent.count({
        where: { targetId: restored.id, action: 'BUYER_CAP_REVIEW_REQUIRED' },
      }),
    ).toBe(1);
    expect(
      await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } }),
    ).toEqual(order);
    expect(
      await db.prisma.auditEvent.count({
        where: {
          targetType: 'ORDER',
          targetId: order.id,
          action: 'ORDER_REVIEW_REQUIRED',
        },
      }),
    ).toBe(1);
    expect(
      (
        await admin.patch(userRoute + '/status', {
          status: 'active',
          reason: 'Account restored',
        })
      ).status,
    ).toBe(200);
    expect(
      await db.prisma.bid.count({
        where: { bidderUserId: banned.id, voidedAt: { not: null } },
      }),
    ).toBe(2);
  });
  it('an owner cannot withdraw an active lot; staff archive and suspension are scoped, atomic, audited and never silently close an order', async () => {
    const seller = await author(),
      other = await author(),
      buyer = await account();
    const [active, scheduled, unrelated] = await Promise.all([
      auction(seller.entity.id, [[buyer.id, 200]]),
      auction(seller.entity.id, [], 'SCHEDULED'),
      auction(other.entity.id, []),
    ]);
    const order = await activeOrder(seller, buyer.id);
    const owner = await signIn(seller.user);
    const hide = await owner.post(`/products/${active.w.id}/hide`, {
      expectedVersion: active.w.contentVersion,
    });
    expect(hide.status).toBe(409);
    expect(await hide.json()).toMatchObject({ code: 'PRODUCT_IN_SALE' });
    const workPath = `/admin/products/${active.w.id}/status`;
    const archive = {
      status: 'ARCHIVED',
      reason: 'Disallowed work',
      expectedVersion: active.w.contentVersion,
    };
    const concurrent = await Promise.all([
      admin.patch(workPath, archive),
      admin.patch(workPath, archive),
    ]);
    expect(concurrent.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: active.listing.id },
      }),
    ).toMatchObject({ status: 'CANCELLED', cancelReason: 'ADMIN_REMOVED' });
    expect(
      await db.prisma.bid.count({
        where: { listingId: active.listing.id, voidedAt: null },
      }),
    ).toBe(1);
    expect(
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: scheduled.listing.id },
      }),
    ).toMatchObject({ status: 'SCHEDULED' });
    expect(
      await db.prisma.auditEvent.count({
        where: { targetId: active.listing.id, action: 'LISTING_CANCELLED' },
      }),
    ).toBe(1);
    const suspend = await admin.patch(
      `/admin/seller-profiles/${seller.entity.id}/status`,
      {
        status: 'SUSPENDED',
        expectedVersion: seller.entity.contentVersion,
        reason: 'Manual suspension',
      },
    );
    expect(suspend.status).toBe(200);
    expect(
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: scheduled.listing.id },
      }),
    ).toMatchObject({ status: 'CANCELLED', cancelReason: 'ADMIN_REMOVED' });
    expect(
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: unrelated.listing.id },
      }),
    ).toMatchObject({ status: 'LIVE' });
    expect(
      await db.prisma.order.findUniqueOrThrow({ where: { id: order.id } }),
    ).toEqual(order);
    expect(
      await db.prisma.auditEvent.count({
        where: { targetId: order.id, action: 'ORDER_REVIEW_REQUIRED' },
      }),
    ).toBe(1);
  });
  it('accepts private contact disclosure changes only at the contact settings endpoint', async () => {
    const user = await account(),
      client = await signIn(user);
    expect(
      (await client.post('/seller/profile', { showContactsToBuyer: true }))
        .status,
    ).toBe(400);
    expect(await db.prisma.author.count({ where: { userId: user.id } })).toBe(
      0,
    );
    await client.post('/seller/profile', {});
    expect(
      (
        await client.request('/me/contacts', {
          method: 'PUT',
          body: { showToBuyer: false },
        })
      ).status,
    ).toBe(200);
    const before = await db.prisma.author.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(
      (
        await client.patch('/seller/profile', {
          expectedVersion: before.contentVersion,
          showContactsToBuyer: true,
        })
      ).status,
    ).toBe(400);
    expect(
      await db.prisma.author.findUniqueOrThrow({ where: { userId: user.id } }),
    ).toEqual(before);
  });
});
