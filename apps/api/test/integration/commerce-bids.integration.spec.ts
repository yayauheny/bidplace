import './commerce-legal-fixture';
import { randomUUID } from 'node:crypto';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { createHttpTestApp, HttpTestClient } from './http-test-app';
import {
  ApiErrorCode,
  placeBidResponseSchema,
  serviceRulesResponseSchema,
} from '@bidplace/contracts';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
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

describe('bind bid intent and standings', () => {
  it('replays the exact bid fact, reports current standing, masks identities, rejects changed amount and hides direct history when work hidden', async () => {
    const db = ctx.prisma,
      { listings, bids } = commerceServices(db),
      owner = await commerceActor(db),
      a = await commerceActor(db),
      b = await commerceActor(db),
      work = await commerceWork(db, owner);
    const lot = await listings.create(owner, work.id, immediateAuction),
      input = bidInput(1000);
    const first = await bids.placeBid(a, lot.id, input);
    expect(first.lot.viewer?.isLeading).toBe(true);
    await expect(
      bids.placeBid(a, lot.id, bidInput(1050)),
    ).rejects.toMatchObject({ apiCode: ApiErrorCode.BID_ALREADY_LEADING });
    await expect(
      bids.placeBid(b, lot.id, bidInput(1000)),
    ).rejects.toMatchObject({ apiCode: ApiErrorCode.BID_TOO_LOW });
    await bids.placeBid(b, lot.id, bidInput(1050));
    const replay = await bids.placeBid(a, lot.id, input);
    expect(replay.bid).toEqual(first.bid);
    expect(replay.lot.viewer?.isLeading).toBe(false);
    await expect(
      bids.placeBid(a, lot.id, { ...input, amountMinor: 1100 }),
    ).rejects.toMatchObject({ apiCode: ApiErrorCode.IDEMPOTENCY_KEY_REUSED });
    const { bids: disabled, listings: pausedListings } = commerceServices(
      db,
      false,
    );
    expect(
      (await pausedListings.getPublicLot(work.publicId, b))?.viewer,
    ).toMatchObject({
      isLeading: true,
      blockedReason: ApiErrorCode.LISTING_NOT_OPEN,
    });
    expect((await disabled.list(lot.id)).bids).toHaveLength(2);
    expect((await disabled.placeBid(a, lot.id, input)).bid).toEqual(first.bid);
    await expect(
      disabled.placeBid(a, lot.id, bidInput(1100)),
    ).rejects.toMatchObject({ status: 404 });
    const history = await bids.list(lot.id);
    expect(history.bids.map((x) => x.participantLabel)).toEqual([
      'Участник 2',
      'Участник 1',
    ]);
    expect(Object.keys(history.bids[0]!).sort()).toEqual([
      'amountMinor',
      'createdAt',
      'participantLabel',
    ]);
    await db.work.update({
      where: { id: work.id },
      data: { status: 'ARCHIVED' },
    });
    await expect(bids.list(lot.id)).rejects.toMatchObject({ status: 404 });
    await expect(bids.placeBid(a, lot.id, input)).rejects.toMatchObject({
      status: 404,
    });
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(2);
  });
  it('rechecks authorization, contact, rules and actor role inside the write transaction', async () => {
    const db = ctx.prisma,
      { listings, bids } = commerceServices(db),
      owner = await commerceActor(db),
      a = await commerceActor(db),
      admin = await commerceActor(db, 'ADMIN'),
      work = await commerceWork(db, owner);
    const lot = await listings.create(owner, work.id, immediateAuction);
    const submit = (auth: typeof a) =>
      bids.placeBid(auth, lot.id, bidInput(1000));
    await expect(submit(owner)).rejects.toMatchObject({
      apiCode: ApiErrorCode.SELF_BID_FORBIDDEN,
    });
    await expect(submit(admin)).rejects.toMatchObject({
      apiCode: ApiErrorCode.ADMIN_BID_FORBIDDEN,
    });
    await db.user.update({
      where: { id: a.sub },
      data: { tradeBlockedAt: new Date(), tradeBlockReason: 'test hold' },
    });
    await expect(submit(a)).rejects.toMatchObject({
      apiCode: ApiErrorCode.BUYER_BLOCKED,
    });
    await db.user.update({
      where: { id: a.sub },
      data: {
        tradeBlockedAt: null,
        tradeBlockReason: null,
        contactTelegram: null,
      },
    });
    await expect(submit(a)).rejects.toMatchObject({
      apiCode: ApiErrorCode.BUYER_CONTACTS_REQUIRED,
    });
    await db.user.update({
      where: { id: a.sub },
      data: { contactTelegram: '@test_buyer' },
    });
    await db.legalAcceptance.deleteMany({ where: { userId: a.sub } });
    await expect(submit(a)).rejects.toMatchObject({
      apiCode: ApiErrorCode.DEAL_RULES_NOT_ACCEPTED,
    });
    await db.user.update({
      where: { id: a.sub },
      data: { sessionVersion: { increment: 1 } },
    });
    await expect(submit(a)).rejects.toMatchObject({ status: 401 });
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(0);
  });
});

it('limits new bid attempts per real lot separately from requests while allowing exact receipt retries', async () => {
  const db = ctx.prisma,
    { listings } = commerceServices(db),
    owner = await commerceActor(db);
  const lot = await listings.create(
    owner,
    (await commerceWork(db, owner)).id,
    immediateAuction,
  );
  const http = await createHttpTestApp(ctx.databaseUrl, undefined, {
    env: { COMMERCE_AUCTIONS_ENABLED: 'true', COMMERCE_FIXED_ENABLED: 'true' },
  });
  try {
    const password = 'test-auction-passphrase';
    const a = await commerceActor(
      db,
      'USER',
      await new PasswordHasherService().hash(password),
    );
    const client = new HttpTestClient(http.baseUrl);
    expect(
      (await client.post('/auth/login', { email: a.email, password })).status,
    ).toBe(201);
    const bid = (id: string, data: ReturnType<typeof bidInput>) =>
      client.post(`/listings/${id}/bids`, data);
    const input = bidInput(1000),
      first = await bid(lot.id, input);
    expect(first.status, await first.clone().text()).toBe(200);
    expect(first.headers.get('cache-control')).toBe('private, no-store');
    const fact = placeBidResponseSchema.parse(await first.json()).bid;
    for (let i = 1; i < 10; i++)
      expect((await bid(lot.id, bidInput(1050))).status).toBe(409);
    expect((await bid(lot.id, bidInput(1050))).status).toBe(429);
    const replay = await bid(lot.id, input);
    expect(replay.status).toBe(200);
    expect(placeBidResponseSchema.parse(await replay.json()).bid).toEqual(fact);
    const counters = () =>
      db.rateLimitCounter.count({ where: { scope: 'commerce:bid-attempt' } });
    const before = await counters();
    for (let i = 12; i < 60; i++)
      expect((await bid(randomUUID(), bidInput(1000))).status).toBe(404);
    expect((await bid(randomUUID(), bidInput(1000))).status).toBe(429);
    expect(await counters()).toBe(before);

    // Independent, account-wide HTTP boundary for fixed-price endpoints too.
    const buyMissing = () =>
      client.post(`/listings/${randomUUID()}/purchase`, bidInput(1000));
    expect((await buyMissing()).status).toBe(404);
    const counter = await db.rateLimitCounter.updateMany({
      where: { scope: 'commerce:purchase-request' },
      data: { count: 60 },
    });
    expect(counter.count).toBe(1);
    expect((await buyMissing()).status).toBe(429);
  } finally {
    await http.close();
  }
});

it('a current buyer cannot bid on an old-terms seller until the seller explicitly accepts the published rules', async () => {
  const db = ctx.prisma,
    { listings } = commerceServices(db);
  const password = 'test-auction-rollover';
  const hash = await new PasswordHasherService().hash(password);
  const seller = await commerceActor(db, 'USER', hash),
    buyer = await commerceActor(db, 'USER', hash);
  const work = await commerceWork(db, seller),
    lot = await listings.create(seller, work.id, immediateAuction);
  // Represent change of published evidence after the listing was created.
  await db.legalAcceptance.updateMany({
    where: { userId: seller.sub },
    data: { documentVersion: 'previously-accepted-edition' },
  });
  const http = await createHttpTestApp(ctx.databaseUrl, undefined, {
    env: { COMMERCE_AUCTIONS_ENABLED: 'true', COMMERCE_FIXED_ENABLED: 'true' },
  });
  try {
    const owner = new HttpTestClient(http.baseUrl, undefined, '192.0.2.41');
    const customer = new HttpTestClient(http.baseUrl, undefined, '192.0.2.42');
    for (const [client, actor] of [
      [owner, seller],
      [customer, buyer],
    ] as const) {
      expect(
        (await client.post('/auth/login', { email: actor.email, password }))
          .status,
      ).toBe(201);
    }
    const input = bidInput(1000);
    const attempt = () => customer.post(`/listings/${lot.id}/bids`, input);
    const denied = await attempt();
    expect(denied.status).toBe(409);
    expect(await denied.json()).toMatchObject({
      code: ApiErrorCode.LISTING_NOT_OPEN,
    });
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(0);
    const published = await owner.get('/auth/rules');
    expect(published.status).toBe(200);
    const { rules } = serviceRulesResponseSchema.parse(await published.json());
    const renew = await owner.post('/auth/rules/accept', {
      rulesVersion: rules.version,
    });
    expect(renew.status, await renew.clone().text()).toBe(201);
    const accepted = await attempt();
    expect(accepted.status, await accepted.clone().text()).toBe(200);
    expect(
      placeBidResponseSchema.parse(await accepted.json()).lot.viewer?.isLeading,
    ).toBe(true);
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(1);
  } finally {
    await http.close();
  }
});
