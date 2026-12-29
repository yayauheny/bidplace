import './commerce-legal-fixture';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  adminReportsResponseSchema,
  adminReviewOrdersResponseSchema,
  apiErrorResponseSchema,
  ordersListResponseSchema,
  orderDetailSchema,
  orderReceiptDataSchema,
  purchaseResponseSchema,
  reportSchema,
} from '@bidplace/contracts';
import { OrdersService } from '../../src/commerce/orders.service';
import { CommerceGuards } from '../../src/commerce/commerce-guards';
import { runTradeMutation } from '../../src/core/database';
import { commerceWork, commerceActor } from './commerce-fixture';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { readPublishedTradeRules } from '../../src/auth/legal-documents';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

let db: IntegrationDatabaseContext, http: HttpTestApp, passwordHash: string;
const password = 'mvp-synthetic-password';
let ip = 0;
async function actor(
  admin = false,
  rulesVersion = readPublishedTradeRules().version,
) {
  const identity = await commerceActor(
    db.prisma,
    admin ? 'ADMIN' : 'USER',
    passwordHash,
    rulesVersion,
  );
  const user = {
    id: identity.sub,
    email: identity.email,
    sessionVersion: identity.sessionVersion,
  };
  const client = new HttpTestClient(http.baseUrl, undefined, `192.0.2.${++ip}`);
  expect(
    (await client.post('/auth/login', { email: user.email, password })).status,
  ).toBe(201);
  return { identity, user, client };
}
async function fixedLot() {
  const seller = await actor();
  const work = await commerceWork(db.prisma, seller.identity);
  const author = await db.prisma.author.findUniqueOrThrow({
    where: { id: work.authorId },
  });
  const cover = await db.prisma.mediaAsset.findFirstOrThrow({
    where: { workId: work.id, kind: 'WORK_PHOTO' },
    orderBy: { position: 'asc' },
  });
  const listing = await db.prisma.listing.create({
    data: {
      workId: work.id,
      type: 'FIXED',
      status: 'LIVE',
      currency: 'BYN',
      priceMinor: 12000,
      startsAt: new Date(Date.now() - 10000),
    },
  });
  return { seller, author, work, cover, listing };
}
const intent = () => ({
  idempotencyKey: randomUUID(),
  amountMinor: 12000,
  confirmed: true,
  comment: 'Original comment',
});
async function purchase(
  f: Awaited<ReturnType<typeof fixedLot>>,
  buyer: Awaited<ReturnType<typeof actor>>,
  body = intent(),
) {
  const response = await buyer.client.post(
    `/listings/${f.listing.id}/purchase`,
    body,
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return purchaseResponseSchema.parse(await response.json());
}
beforeAll(async () => {
  if (!process.env.INTEGRATION_DATABASE_URL)
    throw new Error('Disposable integration database required');
  db = await createIntegrationDatabaseContext();
  http = await createHttpTestApp(db.databaseUrl, undefined, {
    env: { COMMERCE_FIXED_ENABLED: 'true', COMMERCE_AUCTIONS_ENABLED: 'true' },
  });
  passwordHash = await new PasswordHasherService().hash(password);
});
afterAll(async () => {
  try {
    await http?.close();
  } finally {
    await db?.cleanup();
  }
});

it('serializes competing purchases; exact replay returns the original reserve and altered key payload conflicts', async () => {
  const f = await fixedLot(),
    buyers = await Promise.all([actor(), actor()]);
  const body = intent();
  const url = `/listings/${f.listing.id}/purchase`;
  const replies = await Promise.all(
    buyers.map((b) => b.client.post(url, body)),
  );
  expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
  const i = replies.findIndex((r) => r.ok);
  const first = purchaseResponseSchema.parse(await replies[i]!.json());
  const winner = buyers[i]!;
  const persisted = await db.prisma.order.findMany({
    where: { listingId: f.listing.id },
  });
  expect(persisted).toHaveLength(1);
  expect(persisted[0]).toMatchObject({
    buyerUserId: winner.user.id,
    coverAssetIdSnapshot: f.cover.id,
    workPublicIdSnapshot: f.work.publicId,
    status: 'ACTIVE',
  });
  expect(first.lot.mark).toBe('RESERVED');
  expect(await (await winner.client.post(url, body)).json()).toEqual(first);
  for (const changed of [{ amountMinor: 1 }, { comment: 'changed' }]) {
    const response = await winner.client.post(url, { ...body, ...changed });
    expect(response.status).toBe(409);
    expect(apiErrorResponseSchema.parse(await response.json()).code).toBe(
      'IDEMPOTENCY_KEY_REUSED',
    );
  }
  const disabled = vi
    .spyOn(http.app.get(CommerceGuards), 'modeEnabled')
    .mockReturnValue(false);
  try {
    expect(await (await winner.client.post(url, body)).json()).toEqual(first);
    expect((await winner.client.post(url, intent())).status).toBe(404);
  } finally {
    disabled.mockRestore();
  }
  expect(await db.prisma.notificationOutbox.count()).toBe(0);
});

it('binds private order reads, never exposes login email, and keeps only the exact receipt snapshot after hide', async () => {
  const f = await fixedLot(),
    buyer = await actor(),
    outsider = await actor(),
    admin = await actor(true);
  const body = intent(),
    first = await purchase(f, buyer, body),
    path = `/orders/${first.order.publicId}`;
  const detail = async (c: HttpTestClient) =>
    orderDetailSchema.parse(await (await c.get(path)).json());
  expect((await outsider.client.get(path)).status).toBe(404);
  expect(
    (await buyer.client.get(path + '?dealCode=' + first.order.dealCode)).status,
  ).toBe(404);
  expect((await buyer.client.get(path + '/receipt-data')).status).toBe(404);
  expect(
    (await buyer.client.put(path + '/note', { note: 'foreign' })).status,
  ).toBe(403);
  expect(
    (await f.seller.client.put(path + '/note', { note: 'private seller note' }))
      .status,
  ).toBe(200);
  await db.prisma.user.update({
    where: { id: buyer.user.id },
    data: { contactTelegram: 'updated_contact' },
  });
  const sellerCard = await detail(f.seller.client);
  expect(sellerCard.buyerContacts?.telegram).toBe('updated_contact');
  expect(JSON.stringify(sellerCard)).not.toContain(buyer.user.email);
  await db.prisma.author.update({
    where: { id: f.author.id },
    data: { showContactsToBuyer: false },
  });
  const buyerCard = await detail(buyer.client);
  expect(buyerCard.sellerContacts).toBeNull();
  expect(buyerCard.sellerNote).toBeNull();
  expect((await buyer.client.post(path + '/complete', {})).status).toBe(409);
  expect((await f.seller.client.post(path + '/complete', {})).status).toBe(200);
  expect((await f.seller.client.post(path + '/complete', {})).status).toBe(200);
  await db.prisma.work.update({
    where: { id: f.work.id },
    data: { status: 'ARCHIVED', title: 'Changed' },
  });
  const receiptResponse = await buyer.client.get(path + '/receipt-data');
  expect(receiptResponse.status).toBe(200);
  expect(receiptResponse.headers.get('cache-control')).toContain('no-store');
  expect(
    orderReceiptDataSchema.parse(await receiptResponse.json()),
  ).toMatchObject({
    workTitle: f.work.title,
    sellerNameSnapshot: f.author.fullName,
    coverImageUrl: `/api/images/${f.cover.id}`,
  });
  expect((await admin.client.get(path + '/receipt-data')).status).toBe(404);
  expect((await outsider.client.get(path + '/receipt-data')).status).toBe(404);
  expect(
    await (
      await buyer.client.post(`/listings/${f.listing.id}/purchase`, body)
    ).json(),
  ).toEqual(first);
});

it('preserves failed reservations; reasoned admin corrections cannot complete a prior sale while a relist exists', async () => {
  const f = await fixedLot(),
    buyer = await actor(),
    admin = await actor(true),
    first = await purchase(f, buyer);
  const path = `/orders/${first.order.publicId}`;
  expect(
    (await f.seller.client.post(path + '/fail', { reason: 'BUYER_NO_CONTACT' }))
      .status,
  ).toBe(409);
  expect(
    (
      await f.seller.client.post(path + '/fail', {
        reason: 'BUYER_REFUSED',
        confirm: true,
      })
    ).status,
  ).toBe(409);
  expect(
    (await buyer.client.post(path + '/fail', { reason: 'BUYER_REFUSED' }))
      .status,
  ).toBe(400);
  expect(
    (
      await buyer.client.post(path + '/fail', {
        reason: 'BUYER_REFUSED',
        confirm: true,
      })
    ).status,
  ).toBe(200);
  expect(
    (await db.prisma.listing.findUniqueOrThrow({ where: { id: f.listing.id } }))
      .status,
  ).toBe('ENDED');
  const relist = await db.prisma.listing.create({
    data: {
      workId: f.work.id,
      type: 'FIXED',
      status: 'LIVE',
      currency: 'BYN',
      priceMinor: 12000,
      startsAt: new Date(),
    },
  });
  const outcome = '/admin' + path + '/outcome';
  const correction = {
    to: 'COMPLETED',
    reason: 'Operator verified the exchange',
    expectedStatus: 'FAILED',
    expectedFailure: { reason: 'BUYER_REFUSED', faultSide: null },
  };
  expect((await admin.client.post(outcome, correction)).status).toBe(409);
  const buyer2 = await actor();
  await purchase({ ...f, listing: relist }, buyer2);
  expect((await admin.client.post(outcome, correction)).status).toBe(409);
  expect(
    await db.prisma.auditEvent.count({
      where: { action: 'ORDER_OUTCOME', actorUserId: admin.user.id },
    }),
  ).toBe(0);
  expect(
    await db.prisma.order.count({
      where: { workId: f.work.id, status: 'ACTIVE' },
    }),
  ).toBe(1);
});

it('keeps reports participant-only, one OPEN per participant; resolves with audit, without changing the order or creating notifications', async () => {
  const f = await fixedLot(),
    buyer = await actor(),
    outsider = await actor(),
    admin = await actor(true),
    first = await purchase(f, buyer);
  const path = `/orders/${first.order.publicId}`,
    input = { reason: 'NOT_AS_DESCRIBED', text: 'private report text' };
  expect((await outsider.client.post(path + '/reports', input)).status).toBe(
    404,
  );
  const create = await Promise.all([
    buyer.client.post(path + '/reports', input),
    buyer.client.post(path + '/reports', input),
  ]);
  expect(create.map((r) => r.status).sort()).toEqual([201, 409]);
  const report = reportSchema.parse(await create.find((r) => r.ok)!.json());
  expect((await f.seller.client.post(path + '/reports', input)).status).toBe(
    201,
  );
  const queue = adminReportsResponseSchema.parse(
    await (await admin.client.get('/admin/reports?status=OPEN')).json(),
  );
  const found = queue.reports.find((r: { id: string }) => r.id === report.id);
  expect(found).toMatchObject({ reporterRole: 'buyer' });
  expect(found).not.toHaveProperty('reporterUserId');
  expect(found).not.toHaveProperty('buyerUserId');
  expect(found).not.toHaveProperty('sellerUserId');
  const resolution = {
    status: 'UPHELD',
    adminNote: 'Operator checked evidence',
  };
  expect(
    (
      await outsider.client.post(
        `/admin/reports/${report.id}/resolve`,
        resolution,
      )
    ).status,
  ).toBe(403);
  // The moderator resolves the last visible row before loading the next page.
  const open = '/admin/reports?status=OPEN&limit=1';
  const page = adminReportsResponseSchema.parse(
    await (await admin.client.get(open)).json(),
  );
  expect(page.reports[0]).toMatchObject({
    reporterRole: 'seller',
    orderPublicId: first.order.publicId,
  });
  expect(page.nextCursor).toBe(page.reports[0]!.id);
  expect(
    (
      await admin.client.post(
        `/admin/reports/${page.nextCursor}/resolve`,
        resolution,
      )
    ).status,
  ).toBe(200);
  const next = adminReportsResponseSchema.parse(
    await (await admin.client.get(open + '&cursor=' + page.nextCursor)).json(),
  );
  expect(next.reports.map((r) => r.id)).toEqual([report.id]);
  for (let n = 0; n < 2; n++)
    expect(
      (
        await admin.client.post(
          `/admin/reports/${report.id}/resolve`,
          resolution,
        )
      ).status,
    ).toBe(200);
  expect(
    (
      await admin.client.post(`/admin/reports/${report.id}/resolve`, {
        ...resolution,
        status: 'REJECTED',
      })
    ).status,
  ).toBe(409);
  expect(
    await db.prisma.auditEvent.count({
      where: {
        targetType: 'ORDER_REPORT',
        targetId: report.id,
        action: 'REPORT_RESOLVE',
      },
    }),
  ).toBe(1);
  expect(
    (
      await db.prisma.order.findUniqueOrThrow({
        where: { publicId: first.order.publicId },
      })
    ).status,
  ).toBe('ACTIVE');
  const old = new Date(Date.now() - 16 * 86400000);
  await db.prisma.order.update({
    where: { publicId: first.order.publicId },
    data: {
      activatedAt: old,
      completedAt: new Date(+old + 1000),
      contactDeadlineAt: new Date(+old + 3600000),
      status: 'COMPLETED',
    },
  });
  expect((await buyer.client.post(path + '/reports', input)).status).toBe(409);
});

it('rejects stale consent, changed price and revoked in-flight identity before any reservation; the account cap spans different lots', async () => {
  const f = await fixedLot(),
    buyer = await actor(false, 'test-older'),
    body = intent();
  const url = '/listings/' + f.listing.id + '/purchase';

  expect((await buyer.client.post(url, body)).status).toBe(403);
  await db.prisma.legalAcceptance.create({
    data: {
      userId: buyer.user.id,
      documentKind: 'COMMERCE_RULES',
      action: 'ACCEPTED',
      documentVersion: readPublishedTradeRules().version,
      operationKey: 'accept-current',
    },
  });
  expect(
    (await buyer.client.post(url, { ...body, amountMinor: 11999 })).status,
  ).toBe(409);
  expect((await f.seller.client.post(url, body)).status).toBe(403);

  // The HTTP guard already authenticated this principal. Logout commits while its purchase waits for the gate.
  let pending!: Promise<unknown>;
  const service = http.app.get(OrdersService);
  await runTradeMutation(db.prisma, async (tx) => {
    pending = service.purchase(
      {
        sub: buyer.user.id,
        email: buyer.user.email,
        role: 'user',
        sessionVersion: buyer.user.sessionVersion,
      },
      f.listing.id,
      { ...body, confirmed: true },
    );
    await tx.user.update({
      where: { id: buyer.user.id },
      data: { sessionVersion: { increment: 1 } },
    });
  });
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(
    await db.prisma.order.count({ where: { listingId: f.listing.id } }),
  ).toBe(0);

  const activeBuyer = await actor(),
    lots = [f, ...(await Promise.all([fixedLot(), fixedLot(), fixedLot()]))];
  const outcomes = await Promise.all(
    lots.map((l) =>
      activeBuyer.client.post(
        '/listings/' + l.listing.id + '/purchase',
        intent(),
      ),
    ),
  );
  expect(outcomes.map((r) => r.status).sort()).toEqual([200, 200, 200, 409]);
  expect(
    apiErrorResponseSchema.parse(
      await outcomes.find((r) => r.status === 409)!.json(),
    ).code,
  ).toBe('BUYER_ORDER_LIMIT');
  const page = ordersListResponseSchema.parse(
    await (
      await activeBuyer.client.get('/me/orders?role=buyer&state=open&limit=2')
    ).json(),
  );
  expect(page.nextCursor).toBe(page.orders[1]!.publicId);
  expect(
    (
      await activeBuyer.client.post(`/orders/${page.nextCursor}/fail`, {
        reason: 'BUYER_REFUSED',
        confirm: true,
      })
    ).status,
  ).toBe(200);
  const next = ordersListResponseSchema.parse(
    await (
      await activeBuyer.client.get(
        '/me/orders?role=buyer&state=open&limit=2&cursor=' + page.nextCursor,
      )
    ).json(),
  );
  expect([
    ...new Set(
      [...page.orders, ...next.orders].map(
        (o: { publicId: string }) => o.publicId,
      ),
    ),
  ]).toHaveLength(3);
  expect(next.nextCursor).toBeNull();
});

it('allows one cancellation or purchase, never both, and rolls back an incomplete sale snapshot', async () => {
  const f = await fixedLot(),
    buyer = await actor();
  const results = await Promise.all([
    f.seller.client.post('/listings/' + f.listing.id + '/cancel', {}),
    buyer.client.post('/listings/' + f.listing.id + '/purchase', intent()),
  ]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(
    (await db.prisma.listing.findUniqueOrThrow({ where: { id: f.listing.id } }))
      .status,
  ).toBe(results[1]!.ok ? 'ENDED' : 'CANCELLED');
  expect(
    await db.prisma.order.count({ where: { listingId: f.listing.id } }),
  ).toBe(results[1]!.ok ? 1 : 0);
  const damaged = await fixedLot();
  await db.prisma.mediaObject.deleteMany({
    where: { assetId: damaged.cover.id, tier: 'PRIVATE', variant: 'PREVIEW' },
  });
  expect(
    (
      await buyer.client.post(
        '/listings/' + damaged.listing.id + '/purchase',
        intent(),
      )
    ).status,
  ).toBe(409);
  expect(
    await db.prisma.order.count({ where: { listingId: damaged.listing.id } }),
  ).toBe(0);
  expect(
    (
      await db.prisma.listing.findUniqueOrThrow({
        where: { id: damaged.listing.id },
      })
    ).status,
  ).toBe('LIVE');
});

it('applies admin compare-and-set with an audit trail; corrections do not double-charge a report quota', async () => {
  const f = await fixedLot(),
    buyer = await actor(),
    admin = await actor(true),
    { order } = await purchase(f, buyer);
  const path = '/orders/' + order.publicId,
    outcome = '/admin' + path + '/outcome';
  const storedId = (
    await db.prisma.order.findUniqueOrThrow({
      where: { publicId: order.publicId },
    })
  ).id;
  // Simulate the recorded moderation decision after the account/work has been restored.
  await db.prisma.auditEvent.create({
    data: {
      actorUserId: admin.user.id,
      targetType: 'ORDER',
      targetId: storedId,
      action: 'ORDER_REVIEW_REQUIRED',
      reason: 'Synthetic review',
    },
  });
  expect(
    orderDetailSchema.parse(await (await buyer.client.get(path)).json())
      .reviewRequired,
  ).toBe(true);
  expect((await f.seller.client.post(path + '/complete', {})).status).toBe(409);
  expect(
    (
      await buyer.client.post(path + '/fail', {
        reason: 'BUYER_REFUSED',
        confirm: true,
      })
    ).status,
  ).toBe(409);

  const fail = {
    to: 'FAILED',
    failReason: 'ADMIN_CANCELLED',
    faultSide: 'NONE',
    reason: 'Operator reviewed transfer',
    expectedStatus: 'ACTIVE',
  };
  const blind = { to: 'COMPLETED', reason: 'Missing reviewed status' };
  expect((await admin.client.post(outcome, blind)).status).toBe(400);
  const resolvedOutcome = await admin.client.post(outcome, fail);
  expect(resolvedOutcome.status).toBe(200);
  expect(
    orderDetailSchema.parse(await resolvedOutcome.json()).reviewRequired,
  ).toBe(false);
  expect(
    (
      await admin.client.post(outcome, {
        to: 'COMPLETED',
        reason: 'Previously reviewed finding',
        expectedStatus: 'FAILED',
        expectedFailure: { reason: 'ADMIN_CANCELLED', faultSide: 'SELLER' },
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await admin.client.post(outcome, {
        to: 'COMPLETED',
        reason: 'Stale view',
        expectedStatus: 'ACTIVE',
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await admin.client.post(outcome, {
        to: 'COMPLETED',
        reason: 'Payment verified offline',
        expectedStatus: 'FAILED',
        expectedFailure: { reason: 'ADMIN_CANCELLED', faultSide: 'NONE' },
      })
    ).status,
  ).toBe(200);
  const stored = await db.prisma.order.findUniqueOrThrow({
    where: { publicId: order.publicId },
  });
  const audit = await db.prisma.auditEvent.findMany({
    where: {
      actorUserId: admin.user.id,
      targetId: stored.id,
      action: 'ORDER_OUTCOME',
    },
    orderBy: { createdAt: 'asc' },
  });
  expect(audit.map((a) => [a.oldStatus, a.newStatus])).toEqual([
    ['ACTIVE', 'FAILED:ADMIN_CANCELLED:NONE'],
    ['FAILED:ADMIN_CANCELLED:NONE', 'COMPLETED'],
  ]);
  for (let n = 0; n < 5; n++) {
    const url = path + '/reports',
      q = { reason: 'NOT_AS_DESCRIBED', text: 'Synthetic report' };
    const res = await buyer.client.post(url, q);
    expect(res.status).toBe(201);
    if (n === 0) expect((await buyer.client.post(url, q)).status).toBe(409);
    const report = reportSchema.parse(await res.json());
    expect(
      (
        await admin.client.post('/admin/reports/' + report.id + '/resolve', {
          status: 'REJECTED',
          adminNote: 'Operator checked evidence',
        })
      ).status,
    ).toBe(200);
  }
  expect(
    (await buyer.client.post(path + '/reports', { reason: 'NOT_AS_DESCRIBED' }))
      .status,
  ).toBe(429);
  expect(
    await db.prisma.orderReport.count({
      where: { orderId: stored.id, reporterUserId: buyer.user.id },
    }),
  ).toBe(5);
});

it('admin can discover only active moderation-marked orders, page past a resolved item and review it without a participant report', async () => {
  const admin = await actor(true),
    buyer = await actor(),
    unrelatedBuyer = await actor();
  const firstLot = await fixedLot(),
    secondLot = await fixedLot(),
    unrelated = await fixedLot();
  const first = await purchase(firstLot, buyer),
    second = await purchase(secondLot, buyer),
    ordinary = await purchase(unrelated, unrelatedBuyer);
  const queueUrl = '/admin/orders/review';
  expect((await buyer.client.get(queueUrl)).status).toBe(403);
  expect((await new HttpTestClient(http.baseUrl).get(queueUrl)).status).toBe(
    401,
  );
  expect((await admin.client.get(queueUrl + '?limit=51')).status).toBe(400);
  const userPath = '/admin/users/' + buyer.user.id + '/status';
  for (let n = 0; n < 2; n++) {
    expect(
      (
        await admin.client.patch(userPath, {
          status: 'banned',
          reason: 'Synthetic private moderation note',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await admin.client.patch(userPath, {
          status: 'active',
          reason: 'Restored after review',
        })
      ).status,
    ).toBe(200);
  }
  const firstPath = '/orders/' + first.order.publicId;
  const adminDetail = orderDetailSchema.parse(
    await (await admin.client.get(firstPath)).json(),
  );
  const participantDetail = orderDetailSchema.parse(
    await (await firstLot.seller.client.get(firstPath)).json(),
  );
  expect(adminDetail.adminReviewReason).toBe(
    'Synthetic private moderation note',
  );
  expect(participantDetail.reviewRequired).toBe(true);
  expect(participantDetail).not.toHaveProperty('adminReviewReason');
  const queued = await admin.client.get(queueUrl + '?limit=1');
  expect(queued.status).toBe(200);
  expect(queued.headers.get('cache-control')).toContain('no-store');
  const page = adminReviewOrdersResponseSchema.parse(await queued.json());
  expect(page.orders).toHaveLength(1);
  expect(page.nextCursor).toBe(page.orders[0]!.publicId);
  expect(page.orders[0]).toMatchObject({ role: 'admin', status: 'ACTIVE' });
  expect(JSON.stringify(page)).not.toContain(
    'Synthetic private moderation note',
  );
  expect(JSON.stringify(page)).not.toContain(buyer.user.id);
  const resolve = async (id: string) =>
    expect(
      (
        await admin.client.post('/admin/orders/' + id + '/outcome', {
          expectedStatus: 'ACTIVE',
          to: 'FAILED',
          failReason: 'ADMIN_CANCELLED',
          reason: 'Verified handover failed',
        })
      ).status,
    ).toBe(200);
  await resolve(page.orders[0]!.publicId);
  const next = adminReviewOrdersResponseSchema.parse(
    await (
      await admin.client.get(queueUrl + '?limit=1&cursor=' + page.nextCursor)
    ).json(),
  );
  expect(next.orders).toHaveLength(1);
  expect(next.nextCursor).toBeNull();
  expect(
    [...page.orders, ...next.orders].map((o) => o.publicId).sort(),
  ).toEqual([first.order.publicId, second.order.publicId].sort());
  expect(next.orders[0]!.publicId).not.toBe(ordinary.order.publicId);
  await resolve(next.orders[0]!.publicId);
  expect(
    adminReviewOrdersResponseSchema.parse(
      await (await admin.client.get(queueUrl)).json(),
    ),
  ).toEqual({ orders: [], nextCursor: null });
});

it('caps malformed report requests before entering the trade gate', async () => {
  const requester = await actor();
  const scope = 'commerce:report-request';
  const existing = await db.prisma.rateLimitCounter.findMany({
    where: { scope },
    select: { subjectKey: true },
  });
  const path = '/orders/AAAAAAAAAAA/reports';
  expect((await requester.client.post(path, {})).status).toBe(400);
  const ownWindow = await db.prisma.rateLimitCounter.findFirstOrThrow({
    where: { scope, subjectKey: { notIn: existing.map((r) => r.subjectKey) } },
  });
  // Seed the high counter rather than issuing another 59 identical HTTP requests.
  await db.prisma.rateLimitCounter.update({
    where: { scope_subjectKey: { scope, subjectKey: ownWindow.subjectKey } },
    data: { count: 59 },
  });
  expect((await requester.client.post(path, {})).status).toBe(400);
  expect((await requester.client.post(path, {})).status).toBe(429);
  expect(
    await db.prisma.orderReport.count({
      where: { reporterUserId: requester.user.id },
    }),
  ).toBe(0);
});
