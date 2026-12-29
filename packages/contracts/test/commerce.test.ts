import { describe, expect, it } from 'vitest';
import {
  adminOrderOutcomeRequestSchema,
  adminReportsQuerySchema,
  adminReportSchema,
  bidHistoryResponseSchema,
  failOrderRequestSchema,
  bidStepMinor,
  createListingRequestSchema,
  getBidRule,
  orderDetailSchema,
  orderReceiptDataSchema,
  ordersListQuerySchema,
  placeBidRequestSchema,
  placeBidResponseSchema,
  purchaseResponseSchema,
  purchaseRequestSchema,
  reportSchema,
  resolveReportRequestSchema,
  publicLotSchema,
  userContactsRequestSchema,
} from '../src';

const id = '11111111-1111-4111-8111-111111111111';
const publicId = 'q7Xf2Kd9aB1';
const now = '2026-10-30T09:00:00.000Z';
const intent = {
  amountMinor: 500,
  confirmed: true,
  idempotencyKey: 'attempt-1',
};
const summary = {
  publicId,
  dealCode: '123456',
  status: 'ACTIVE',
  source: 'FIXED_PURCHASE',
  amountMinor: 500,
  currency: 'BYN',
  workTitle: 'Bowl',
  workPublicId: publicId,
  coverImageUrl: null,
  role: 'buyer',
  createdAt: now,
};
const detail = {
  ...summary,
  reviewRequired: false,
  contactDeadlineAt: now,
  buyerComment: null,
  sellerNote: null,
  failReason: null,
  faultSide: null,
  completedAt: null,
  failedAt: null,
  buyerContacts: {
    phone: '+1234567',
    telegram: null,
    instagram: null,
    vk: null,
  },
  sellerContacts: null,
  sellerContactHint: null,
};
const lot = {
  id,
  type: 'AUCTION',
  effectiveStatus: 'LIVE',
  currency: 'BYN',
  priceMinor: 500,
  minimumBidMinor: 550,
  bidStepMinor: 50,
  bidCount: 1,
  startsAt: now,
  endsAt: now,
  contactWindowHours: 24,
  mark: 'AUCTION',
  serverNow: now,
  viewer: null,
};

describe('commerce wire invariants', () => {
  it('pins historical pricing to currency/version and exact threshold boundaries', () => {
    const fixtures = {
      BYN: [
        [2500, 50, 100],
        [10000, 100, 500],
        [50000, 500, 1000],
        [100000, 1000, 2500],
      ],
      RUB: [
        [50000, 1000, 2500],
        [250000, 2500, 10000],
        [1000000, 10000, 25000],
        [2500000, 25000, 50000],
      ],
    } as const;
    for (const currency of ['BYN', 'RUB'] as const) {
      const rule = getBidRule(currency, currency + '_V1');
      expect(rule.amountUnitMinor).toBe(currency === 'RUB' ? 500 : 50);
      for (const row of rule.steps)
        expect(row.stepMinor % rule.amountUnitMinor).toBe(0);
      for (const [threshold, before, at] of fixtures[currency]) {
        expect(bidStepMinor(currency, threshold - 1, currency + '_V1')).toBe(
          before,
        );
        expect(bidStepMinor(currency, threshold, currency + '_V1')).toBe(at);
      }
    }
    expect(getBidRule('BYN', 'BYN_V1')).toMatchObject({
      softCloseSeconds: 60,
      maxExtensionSeconds: 600,
    });
    expect(() => getBidRule('BYN', 'RUB_V1')).toThrow();
    expect(() => getBidRule('BYN', 'BYN_V900')).toThrow();
  });

  it('binds a positive bounded amount and an explicit confirmation to every buying intent', () => {
    for (const schema of [placeBidRequestSchema, purchaseRequestSchema]) {
      expect(schema.parse(intent)).toEqual(intent);
      for (const change of [
        { confirmed: false },
        { confirmed: undefined },
        { amountMinor: undefined },
        { amountMinor: 100_000_001 },
        { amountMinor: 1.5 },
        { idempotencyKey: 'short' },
      ])
        expect(schema.safeParse({ ...intent, ...change }).success).toBe(false);
    }
    expect(
      purchaseRequestSchema.parse({ ...intent, comment: '  Pickup  ' }).comment,
    ).toBe('Pickup');
  });

  it('uses explicit server-now or scheduled timing, never uses a device clock as the auction authority', () => {
    const fixed = {
      type: 'FIXED',
      startMode: 'now',
      priceMinor: 100,
      currency: 'BYN',
    };
    const auction = {
      type: 'AUCTION',
      startMode: 'now',
      startPriceMinor: 2500,
      currency: 'BYN',
      durationDays: 1,
    };
    const scheduled = {
      type: 'AUCTION',
      startMode: 'scheduled',
      startPriceMinor: 2500,
      currency: 'BYN',
      startsAt: '2100-01-01T00:00:00.000Z',
      endsAt: '2100-01-02T00:00:00.000Z',
    };
    expect(createListingRequestSchema.parse(fixed).contactWindowHours).toBe(24);
    expect(createListingRequestSchema.safeParse(auction).success).toBe(true);
    expect(createListingRequestSchema.safeParse(scheduled).success).toBe(true);
    for (const invalid of [
      { ...fixed, startsAt: now },
      { ...fixed, priceMinor: 0 },
      { ...auction, durationDays: 15 },
      { ...auction, startPriceMinor: 2499 },
      { ...scheduled, endsAt: scheduled.startsAt },
      { ...auction, contactWindowHours: 10 },
    ])
      expect(createListingRequestSchema.safeParse(invalid).success).toBe(false);
  });

  it('keeps public bids anonymous/bounded, and does not expose a contact or source on the lot', () => {
    const bid = {
      amountMinor: 500,
      createdAt: now,
      participantLabel: 'Участник 3',
    };
    expect(bidHistoryResponseSchema.parse({ bids: [bid] }).bids).toEqual([bid]);
    expect(
      bidHistoryResponseSchema.safeParse({
        bids: [{ ...bid, bidderUserId: id }],
      }).success,
    ).toBe(false);
    expect(
      bidHistoryResponseSchema.safeParse({ bids: Array(21).fill(bid) }).success,
    ).toBe(false);
    expect(publicLotSchema.safeParse(lot).success).toBe(true);
    expect(
      publicLotSchema.safeParse({
        ...lot,
        viewer: {
          role: 'buyer',
          isLeading: false,
          blockedReason: null,
          canCancel: true,
        },
      }).success,
    ).toBe(false);
    expect(
      publicLotSchema.safeParse({ ...lot, sellerEmail: 'owner@example.test' })
        .success,
    ).toBe(false);
  });

  it('rejects contradictory trade views and private data even inside a legitimate shape', () => {
    expect(publicLotSchema.safeParse({ ...lot, type: 'FIXED' }).success).toBe(
      false,
    );
    expect(
      publicLotSchema.safeParse({ ...lot, minimumBidMinor: 100_000_001 })
        .success,
    ).toBe(false);
    expect(
      publicLotSchema.safeParse({
        ...lot,
        viewer: {
          role: 'buyer',
          isLeading: false,
          canCancel: false,
          blockedReason: 'private admin note',
        },
      }).success,
    ).toBe(false);
    expect(
      orderDetailSchema.safeParse({ ...detail, reviewRequired: true }).success,
    ).toBe(true);
    expect(
      orderDetailSchema.safeParse({
        ...detail,
        status: 'COMPLETED',
        completedAt: now,
        reviewRequired: true,
      }).success,
    ).toBe(false);
    expect(
      orderDetailSchema.safeParse({
        ...detail,
        reviewRequired: true,
        adminReviewReason: 'private reason',
      }).success,
    ).toBe(false);
    expect(
      orderDetailSchema.safeParse({ ...detail, sellerNote: 'private note' })
        .success,
    ).toBe(false);
    expect(
      orderDetailSchema.safeParse({
        ...detail,
        status: 'COMPLETED',
        completedAt: null,
      }).success,
    ).toBe(false);
  });

  it('binds mutation responses to the correct kind of listing, price and order source', () => {
    const fixed = {
      ...lot,
      type: 'FIXED',
      minimumBidMinor: null,
      bidStepMinor: null,
      endsAt: null,
      bidCount: 0,
    };
    const confirmation = {
      order: {
        publicId,
        dealCode: '123456',
        status: 'ACTIVE',
        source: 'FIXED_PURCHASE',
        amountMinor: 500,
        currency: 'BYN',
        activatedAt: now,
        contactDeadlineAt: now,
        buyerComment: null,
      },
      lot: fixed,
    };
    expect(purchaseResponseSchema.safeParse(confirmation).success).toBe(true);
    for (const response of [
      { ...confirmation, lot },
      {
        ...confirmation,
        order: { ...confirmation.order, source: 'AUCTION_WIN' },
      },
      { ...confirmation, lot: { ...fixed, priceMinor: 501 } },
      { ...confirmation, lot: { ...fixed, currency: 'RUB' } },
    ])
      expect(purchaseResponseSchema.safeParse(response).success).toBe(false);
    expect(
      placeBidResponseSchema.safeParse({
        bid: {
          id,
          amountMinor: 500,
          createdAt: now,
          participantLabel: 'Участник 2',
        },
        lot: fixed,
      }).success,
    ).toBe(false);
  });

  it('accepts a reservation with declared contacts but rejects login email, removed states and old offer fields', () => {
    expect(orderDetailSchema.parse(detail).status).toBe('ACTIVE');
    for (const change of [
      {
        buyerContacts: {
          ...detail.buyerContacts,
          email: 'private@example.test',
        },
      },
      { source: 'SECOND_CHANCE' },
      { status: 'OFFERED' },
      { failReason: 'OFFER_EXPIRED' },
      { offerExpiresAt: null },
    ])
      expect(
        orderDetailSchema.safeParse({ ...detail, ...change }).success,
      ).toBe(false);
    const receipt = {
      publicId,
      dealCode: summary.dealCode,
      workTitle: summary.workTitle,
      sellerNameSnapshot: 'Maker',
      amountMinor: 500,
      currency: 'BYN',
      source: 'FIXED_PURCHASE',
      completedAt: now,
      coverImageUrl: '/api/images/' + id,
    };
    expect(orderReceiptDataSchema.parse(receipt).coverImageUrl).toBe(
      receipt.coverImageUrl,
    );
    for (const change of [
      { coverImageUrl: receipt.coverImageUrl + '?source=true' },
      { coverImageUrl: 'https://example.test/a' },
      { buyerContacts: {} },
    ])
      expect(
        orderReceiptDataSchema.safeParse({ ...receipt, ...change }).success,
      ).toBe(false);
  });

  it('validates explicit phone/social deals and never accepts arbitrary contact URLs', () => {
    for (const input of [
      { phone: '+1234567' },
      { telegram: '@seller' },
      { instagram: 'https://instagram.com/maker' },
      { vk: 'https://vk.com/club1' },
    ])
      expect(userContactsRequestSchema.safeParse(input).success).toBe(true);
    for (const input of [
      { phone: '375291234567' },
      { telegram: 'http://t.me/seller' },
      { instagram: '' },
      { vk: 'https://unsafe.example/path' },
    ])
      expect(userContactsRequestSchema.safeParse(input).success).toBe(false);
  });

  it('ties reports to an order; a note resolves a report but cannot secretly change the sale', () => {
    const report = {
      id,
      orderPublicId: publicId,
      reason: 'FRAUD',
      text: null,
      status: 'OPEN',
      createdAt: now,
      resolvedAt: null,
    };
    expect(reportSchema.parse(report).orderPublicId).toBe(publicId);
    expect(
      reportSchema.safeParse({ ...report, targetType: 'WORK', targetId: id })
        .success,
    ).toBe(false);
    expect(
      resolveReportRequestSchema.safeParse({
        status: 'REJECTED',
        adminNote: 'Resolved',
      }).success,
    ).toBe(true);
    expect(
      resolveReportRequestSchema.safeParse({
        status: 'UPHELD',
        adminNote: 'Resolved',
        orderAction: { to: 'COMPLETED' },
      }).success,
    ).toBe(false);
    expect(
      adminOrderOutcomeRequestSchema.safeParse({
        to: 'COMPLETED',
        reason: 'No observed status',
      }).success,
    ).toBe(false);
    expect(
      adminOrderOutcomeRequestSchema.safeParse({
        to: 'FAILED',
        reason: 'Rechecked',
      }).success,
    ).toBe(false);
    expect(
      adminOrderOutcomeRequestSchema.safeParse({
        to: 'FAILED',
        expectedStatus: 'ACTIVE',
        failReason: 'ADMIN_CANCELLED',
        faultSide: 'NONE',
        reason: 'Rechecked',
      }).success,
    ).toBe(true);
  });

  it('requires the full observed failure only when correcting a failed order', () => {
    const active = {
      to: 'COMPLETED',
      expectedStatus: 'ACTIVE',
      reason: 'Посылка получена',
    };
    const failed = { ...active, expectedStatus: 'FAILED' };
    const expectedFailure = { reason: 'BUYER_NO_CONTACT', faultSide: null };
    expect(adminOrderOutcomeRequestSchema.safeParse(active).success).toBe(true);
    expect(
      adminOrderOutcomeRequestSchema.safeParse({ ...active, expectedFailure })
        .success,
    ).toBe(false);
    expect(adminOrderOutcomeRequestSchema.safeParse(failed).success).toBe(
      false,
    );
    expect(
      adminOrderOutcomeRequestSchema.safeParse({ ...failed, expectedFailure })
        .success,
    ).toBe(true);
  });

  it('identifies only the reporting side in the moderation queue, not internal party IDs', () => {
    const safe = {
      id,
      orderPublicId: publicId,
      reason: 'OTHER',
      text: null,
      status: 'OPEN',
      createdAt: now,
      resolvedAt: null,
      reporterRole: 'seller',
      adminNote: null,
    };
    expect(adminReportSchema.safeParse(safe).success).toBe(true);
    expect(
      adminReportSchema.safeParse({ ...safe, buyerUserId: id }).success,
    ).toBe(false);
  });

  it('requires explicit buyer refusal and a separate audited admin override', () => {
    expect(
      failOrderRequestSchema.safeParse({ reason: 'BUYER_REFUSED' }).success,
    ).toBe(false);
    expect(
      failOrderRequestSchema.safeParse({
        reason: 'BUYER_REFUSED',
        confirm: true,
      }).success,
    ).toBe(true);
    expect(
      failOrderRequestSchema.safeParse({ reason: 'ADMIN_CANCELLED' }).success,
    ).toBe(false);
  });

  it('accepts bounded ordered-list cursors; rejects invalid or unbounded reads', () => {
    expect(
      ordersListQuerySchema.parse({
        role: 'buyer',
        state: 'closed',
        cursor: publicId,
        limit: '20',
      }).limit,
    ).toBe(20);
    expect(
      adminReportsQuerySchema.parse({ cursor: id, limit: '20' }).limit,
    ).toBe(20);
    expect(adminReportsQuerySchema.safeParse({ cursor: 'x' }).success).toBe(
      false,
    );
    expect(
      ordersListQuerySchema.safeParse({
        role: 'seller',
        state: 'open',
        limit: 51,
      }).success,
    ).toBe(false);
  });
});
