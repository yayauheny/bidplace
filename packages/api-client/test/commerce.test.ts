import { describe, expect, it } from 'vitest';

import type { CreateListingRequest } from '@bidplace/contracts';

import { createApiClient } from '../src';

const now = '2026-10-30T09:00:00.000Z';
const listingId = '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1';
const productId = '11111111-1111-4111-8111-111111111111';
const idempotencyKey = 'bid-key-1';

const lot = {
  id: listingId,
  type: 'AUCTION',
  effectiveStatus: 'LIVE',
  currency: 'BYN',
  priceMinor: 2_500,
  minimumBidMinor: 2_600,
  bidStepMinor: 100,
  bidCount: 1,
  startsAt: now,
  endsAt: '2026-11-02T09:00:00.000Z',
  contactWindowHours: 24,
  mark: 'AUCTION',
  serverNow: now,
  viewer: {
    role: 'buyer',
    isLeading: true,
    canCancel: false,
    blockedReason: null,
  },
};

const placedBid = {
  bid: {
    id: '33333333-3333-4333-8333-333333333333',
    amountMinor: 2_600,
    createdAt: now,
    participantLabel: 'Участник 1',
  },
  lot,
};

const orders = {
  nextCursor: null,
  orders: [
    {
      publicId: 'q7Xf2Kd9aB1',
      dealCode: '123456',
      status: 'ACTIVE',
      source: 'FIXED_PURCHASE',
      amountMinor: 2_500,
      currency: 'BYN',
      workTitle: 'Bowl',
      workPublicId: 'work1',
      coverImageUrl: null,
      role: 'buyer',
      createdAt: now,
    },
  ],
};

function client(fetchImpl: typeof fetch) {
  return createApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl,
  });
}

describe('commerce client', () => {
  it('loads receipt data only from the dedicated endpoint and rejects private fields', async () => {
    const data = {
      publicId: 'q7Xf2Kd9aB1',
      dealCode: '123456',
      workTitle: 'Bowl',
      sellerNameSnapshot: 'Author',
      amountMinor: 2500,
      currency: 'BYN',
      source: 'FIXED_PURCHASE',
      completedAt: now,
      coverImageUrl: null,
    };
    const calls: string[] = [];
    const api = client(async (input) => {
      calls.push(String(input));
      return new Response(JSON.stringify(data), {
        headers: { 'content-type': 'application/json' },
      });
    });
    await expect(
      api.commerce.getOrderReceiptData(data.publicId),
    ).resolves.toEqual(data);
    expect(calls).toEqual([
      'https://api.example.test/api/orders/q7Xf2Kd9aB1/receipt-data',
    ]);
    const invalid = client(
      async () =>
        new Response(JSON.stringify({ ...data, sellerNote: 'private' }), {
          headers: { 'content-type': 'application/json' },
        }),
    );
    await expect(
      invalid.commerce.getOrderReceiptData(data.publicId),
    ).rejects.toThrow();
  });

  it.each([
    {
      type: 'FIXED',
      startMode: 'now',
      currency: 'BYN',
      priceMinor: 1_500,
      contactWindowHours: 24,
    },
    {
      type: 'AUCTION',
      startMode: 'now',
      durationDays: 1,
      currency: 'BYN',
      startPriceMinor: 1_000,
      contactWindowHours: 24,
    },
    {
      type: 'AUCTION',
      startMode: 'scheduled',
      startsAt: '2026-11-05T12:00:00.000Z',
      endsAt: '2026-11-06T12:00:00.000Z',
      currency: 'BYN',
      startPriceMinor: 1_000,
      contactWindowHours: 24,
    },
  ] satisfies CreateListingRequest[])(
    'sends the explicit $type $startMode contract unchanged',
    async (body) => {
      let sent: unknown;
      const api = client(async (_url, init) => {
        sent = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            id: listingId,
            type: body.type,
            status: body.startMode === 'scheduled' ? 'SCHEDULED' : 'LIVE',
            startsAt: now,
            endsAt: body.type === 'AUCTION' ? '2026-11-06T12:00:00.000Z' : null,
            contactWindowHours: 24,
          }),
          { headers: { 'content-type': 'application/json' } },
        );
      });
      await api.commerce.createListing(productId, body);
      expect(sent).toEqual(body);
    },
  );

  it('places a bid on the listing path and parses the bid and lot', async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const api = client(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body:
          init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      });
      return new Response(JSON.stringify(placedBid), {
        headers: { 'content-type': 'application/json' },
      });
    });

    await expect(
      api.commerce.placeBid(listingId, {
        amountMinor: 2_600,
        idempotencyKey,
        confirmed: true,
      }),
    ).resolves.toEqual(placedBid);
    expect(calls).toEqual([
      {
        url: `https://api.example.test/api/listings/${listingId}/bids`,
        method: 'POST',
        body: { amountMinor: 2_600, idempotencyKey, confirmed: true },
      },
    ]);

    const rejected = client(async () => {
      throw new Error('fetch should not run');
    });
    expect(() =>
      rejected.commerce.placeBid(listingId, {
        amountMinor: 2_600,
        idempotencyKey: 'short',
        confirmed: true,
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
  });

  it('lists the caller orders for a role and state', async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const api = client(async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body: init?.body,
      });
      return new Response(JSON.stringify(orders), {
        headers: { 'content-type': 'application/json' },
      });
    });

    await expect(
      api.commerce.listOrders({ role: 'buyer', state: 'open' }),
    ).resolves.toEqual(orders);
    expect(calls).toEqual([
      {
        url: 'https://api.example.test/api/me/orders?role=buyer&state=open',
        method: 'GET',
        body: undefined,
      },
    ]);
  });

  it('uses the bound actor for a confirmed purchase and rejects missing intent before sending', async () => {
    let calls = 0;
    const api = createApiClient({
      baseUrl: 'https://api.example.test',
      sessionBinding: 'session-marker',
      fetchImpl: async (url, init) => {
        ++calls;
        expect(new Headers(init?.headers).get('x-bidplace-session')).toBe(
          'session-marker',
        );
        expect(new Headers(init?.headers).get('x-bidplace-request')).toBe('1');
        expect(String(url)).toBe(
          'https://api.example.test/api/listings/' + listingId + '/purchase',
        );
        expect(JSON.parse(String(init?.body))).toEqual({
          idempotencyKey,
          amountMinor: 2500,
          confirmed: true,
        });
        return Response.json({
          order: {
            publicId: 'q7Xf2Kd9aB1',
            dealCode: '123456',
            status: 'ACTIVE',
            source: 'FIXED_PURCHASE',
            amountMinor: 2500,
            currency: 'BYN',
            activatedAt: now,
            contactDeadlineAt: now,
            buyerComment: null,
          },
          lot: {
            ...lot,
            type: 'FIXED',
            mark: 'RESERVED',
            endsAt: null,
            minimumBidMinor: null,
            bidStepMinor: null,
            bidCount: 0,
          },
        });
      },
    });
    expect(() =>
      api.commerce.purchase(listingId, {
        amountMinor: 0,
        idempotencyKey,
        confirmed: true,
      }),
    ).toThrow();
    await expect(
      api.commerce.purchase(listingId, {
        amountMinor: 2500,
        idempotencyKey,
        confirmed: true,
      }),
    ).resolves.toMatchObject({ order: { status: 'ACTIVE' } });
    expect(calls).toBe(1);
  });

  it('requires a well-formed server availability response, not an optimistic default', async () => {
    const off = client(async (url) => {
      expect(String(url)).toBe(
        'https://api.example.test/api/commerce/availability',
      );
      return Response.json({ auction: false, fixed: false });
    });
    await expect(off.commerce.getAvailability()).resolves.toEqual({
      auction: false,
      fixed: false,
    });
    const invalid = client(async () => Response.json({ auction: true }));
    await expect(invalid.commerce.getAvailability()).rejects.toThrow();
  });
});
