import { z } from 'zod';

import { idempotencyKeySchema } from './auth';
import { apiErrorCodeSchema } from './error';
import {
  listingStatusSchema,
  listingTypeSchema,
  orderStatusSchema,
} from './enums';
import { isoDateTimeSchema, uuidSchema } from './primitives';
import { bidStepMinor, COMMERCE_CURRENCIES } from './auction-rules';
export * from './auction-rules';

const DAY_MS = 24 * 60 * 60 * 1000;

export const COMMERCE_LIMITS = {
  maxAmountMinor: 100_000_000,
  auctionMinDays: 1,
  auctionMaxDays: 14,
  scheduleMaxDays: 30,
  buyerActiveOrders: 3,
  contactWindowHours: [1, 6, 24, 48, 72],
  defaultContactWindowHours: 24,
  reportWindowDays: 14,
} as const;

export const ORDER_SOURCES = ['AUCTION_WIN', 'FIXED_PURCHASE'] as const;
export const ORDER_FAIL_REASONS = [
  'BUYER_REFUSED',
  'BUYER_NO_CONTACT',
  'BUYER_INVALID_CONTACTS',
  'SELLER_REFUSED',
  'ADMIN_CANCELLED',
] as const;
export const FAULT_SIDES = ['BUYER', 'SELLER', 'NONE'] as const;
export const REPORT_STATUSES = ['OPEN', 'UPHELD', 'REJECTED'] as const;
export const REPORT_REASONS = [
  'NO_CONTACT',
  'TERMS_CHANGED',
  'NOT_AS_DESCRIBED',
  'NOT_HANDED_OVER',
  'FRAUD',
  'OTHER',
] as const;
export const EFFECTIVE_LISTING_STATES = [
  'SCHEDULED',
  'LIVE',
  'AWAITING_CLOSE',
  'ENDED',
  'CANCELLED',
] as const;
export const LOT_MARKS = [
  'BUY',
  'AUCTION',
  'SCHEDULED',
  'RESERVED',
  'SOLD',
] as const;
const publicIdSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
const pageLimitSchema = z.coerce.number().int().min(1).max(50).optional();

const currencySchema = z.enum(COMMERCE_CURRENCIES);

const amountMinorSchema = z
  .number()
  .int()
  .positive()
  .max(COMMERCE_LIMITS.maxAmountMinor);

const contactWindowHoursSchema = z
  .number()
  .int()
  .refine(
    (value): value is (typeof COMMERCE_LIMITS.contactWindowHours)[number] =>
      (COMMERCE_LIMITS.contactWindowHours as readonly number[]).includes(value),
    { message: 'Contact window must be 1, 6, 24, 48 or 72 hours' },
  );

const listingFields = {
  currency: currencySchema,
  contactWindowHours: contactWindowHoursSchema.default(
    COMMERCE_LIMITS.defaultContactWindowHours,
  ),
};

const auctionListingSchema = z
  .object({
    type: z.literal('AUCTION'),
    startMode: z.literal('scheduled'),
    startsAt: isoDateTimeSchema,
    startPriceMinor: amountMinorSchema,
    endsAt: isoDateTimeSchema,
    ...listingFields,
  })
  .strict();

export const adminRemoveListingRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(2000),
  })
  .strict();

const immediateFixedListingSchema = z
  .object({
    type: z.literal('FIXED'),
    startMode: z.literal('now'),
    priceMinor: amountMinorSchema,
    ...listingFields,
  })
  .strict();

const immediateAuctionListingSchema = z
  .object({
    type: z.literal('AUCTION'),
    startMode: z.literal('now'),
    durationDays: z
      .number()
      .int()
      .min(COMMERCE_LIMITS.auctionMinDays)
      .max(COMMERCE_LIMITS.auctionMaxDays),
    startPriceMinor: amountMinorSchema,
    ...listingFields,
  })
  .strict();

export const createListingRequestSchema = z
  .union([
    auctionListingSchema,
    immediateFixedListingSchema,
    immediateAuctionListingSchema,
  ])
  .superRefine((value, context) => {
    if (value.startMode === 'scheduled') {
      // Only a relative duration is knowable here. The server checks its scheduling
      // window against the database clock after acquiring the trade gate.
      const duration = Date.parse(value.endsAt) - Date.parse(value.startsAt);
      if (
        duration < COMMERCE_LIMITS.auctionMinDays * DAY_MS ||
        duration > COMMERCE_LIMITS.auctionMaxDays * DAY_MS
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endsAt'],
          message: 'Auction length must be from 1 to 14 days',
        });
      }
    }
    if (
      value.type === 'AUCTION' &&
      value.startPriceMinor %
        bidStepMinor(value.currency, value.startPriceMinor) !==
        0
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['startPriceMinor'],
        message: 'Start price must be a multiple of the bid step',
      });
    }
  });

const confirmedIntent = {
  amountMinor: amountMinorSchema,
  idempotencyKey: idempotencyKeySchema,
  confirmed: z.literal(true),
};
export const placeBidRequestSchema = z.object(confirmedIntent).strict();
export const purchaseRequestSchema = z
  .object({
    ...confirmedIntent,
    comment: z.string().trim().max(500).optional(),
  })
  .strict();

// A buyer refusal is an explicit terminal decision, not a dismiss action.
export const failOrderRequestSchema = z.union([
  z
    .object({ reason: z.literal('BUYER_REFUSED'), confirm: z.literal(true) })
    .strict(),
  z
    .object({
      reason: z.enum([
        'BUYER_NO_CONTACT',
        'BUYER_INVALID_CONTACTS',
        'SELLER_REFUSED',
      ]),
    })
    .strict(),
]);

export const commerceAvailabilitySchema = z
  .object({
    auction: z.boolean(),
    fixed: z.boolean(),
  })
  .strict();

export const ordersListQuerySchema = z
  .object({
    role: z.enum(['buyer', 'seller']),
    state: z.enum(['open', 'closed']),
    cursor: publicIdSchema.optional(),
    limit: pageLimitSchema,
  })
  .strict();

export const adminOrderReasonRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(2000),
  })
  .strict();

const adminOutcomeReason = z.string().trim().min(1).max(2000);

// Compare the previous outcome, not the whole order: unrelated note edits must not block moderation.
const observedOutcome = {
  expectedStatus: orderStatusSchema,
  expectedFailure: z
    .object({
      reason: z.enum(ORDER_FAIL_REASONS),
      faultSide: z.enum(FAULT_SIDES).nullable(),
    })
    .strict()
    .optional(),
};
export const adminOrderOutcomeRequestSchema = z
  .discriminatedUnion('to', [
    z
      .object({
        to: z.literal('COMPLETED'),
        ...observedOutcome,
        reason: adminOutcomeReason,
      })
      .strict(),
    z
      .object({
        to: z.literal('FAILED'),
        ...observedOutcome,
        failReason: z.enum(ORDER_FAIL_REASONS),
        faultSide: z.enum(FAULT_SIDES).optional(),
        reason: adminOutcomeReason,
      })
      .strict(),
  ])
  .refine(
    (request) =>
      (request.expectedStatus === 'FAILED') ===
      (request.expectedFailure !== undefined),
    {
      message: 'Supply the observed failure only for a previously failed order',
      path: ['expectedFailure'],
    },
  );

export const orderNoteRequestSchema = z
  .object({
    note: z.string().trim().max(1000),
  })
  .strict();

export const createReportRequestSchema = z
  .object({
    reason: z.enum(REPORT_REASONS),
    text: z.string().trim().max(1000).optional(),
  })
  .strict();

export const resolveReportRequestSchema = z
  .object({
    status: z.enum(['UPHELD', 'REJECTED']),
    adminNote: z.string().trim().min(1).max(2000),
  })
  .strict();

export const adminReviewOrdersQuerySchema = z
  .object({ cursor: publicIdSchema.optional(), limit: pageLimitSchema })
  .strict();

export const adminReportsQuerySchema = z
  .object({
    status: z.enum(REPORT_STATUSES).optional(),
    cursor: uuidSchema.optional(),
    limit: pageLimitSchema,
  })
  .strict();

const viewerSchema = z
  .object({
    role: z.enum(['visitor', 'seller', 'buyer', 'admin']),
    isLeading: z.boolean(),
    canCancel: z.boolean(),
    blockedReason: apiErrorCodeSchema.nullable(),
  })
  .strict()
  .refine((row) => row.role === 'seller' || !row.canCancel, {
    message: 'Only the seller can withdraw this lot',
  });

export const publicLotSchema = z
  .object({
    id: uuidSchema,
    type: listingTypeSchema,
    effectiveStatus: z.enum(EFFECTIVE_LISTING_STATES),
    currency: currencySchema,
    priceMinor: amountMinorSchema,
    minimumBidMinor: amountMinorSchema.nullable(),
    bidStepMinor: amountMinorSchema.nullable(),
    bidCount: z.number().int().nonnegative(),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema.nullable(),
    contactWindowHours: contactWindowHoursSchema,
    mark: z.enum(LOT_MARKS).nullable(),
    serverNow: isoDateTimeSchema,
    viewer: viewerSchema.nullable(),
  })
  .strict()
  .refine(
    (lot) =>
      lot.type === 'FIXED'
        ? lot.bidStepMinor === null &&
          lot.minimumBidMinor === null &&
          lot.endsAt === null &&
          lot.bidCount === 0
        : lot.bidStepMinor !== null && lot.endsAt !== null,
    { message: 'Inconsistent bid fields for listing type' },
  );

export const bidHistoryResponseSchema = z
  .object({
    bids: z
      .array(
        z
          .object({
            amountMinor: amountMinorSchema,
            createdAt: isoDateTimeSchema,
            participantLabel: z.string().regex(/^Участник \d+$/),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

// A receipt cover is a snapshot asset, not a public CDN URL or a source download.
const orderCoverSchema = z
  .string()
  .regex(
    /^\/api\/images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  )
  .nullable();

const orderSummaryFields = {
  publicId: publicIdSchema,
  dealCode: z.string().regex(/^\d{6}$/),
  status: orderStatusSchema,
  source: z.enum(ORDER_SOURCES),
  amountMinor: amountMinorSchema,
  currency: currencySchema,
  workTitle: z.string().trim().min(1).max(200),
  workPublicId: z.string().trim().min(1).max(16),
  coverImageUrl: orderCoverSchema,
  role: z.enum(['buyer', 'seller', 'admin']),
  createdAt: isoDateTimeSchema,
};

export const orderSummarySchema = z.object(orderSummaryFields).strict();

const orderContactsSchema = z
  .object({
    phone: z.string().nullable(),
    telegram: z.string().nullable(),
    instagram: z.string().nullable(),
    vk: z.string().nullable(),
  })
  .strict();

export const orderDetailSchema = orderSummarySchema
  .extend({
    reviewRequired: z.boolean(),
    adminReviewReason: z.string().max(2000).nullable().optional(),
    contactDeadlineAt: isoDateTimeSchema,
    buyerComment: z.string().max(500).nullable(),
    sellerNote: z.string().max(1000).nullable(),
    failReason: z.enum(ORDER_FAIL_REASONS).nullable(),
    faultSide: z.enum(FAULT_SIDES).nullable(),
    completedAt: isoDateTimeSchema.nullable(),
    failedAt: isoDateTimeSchema.nullable(),
    buyerContacts: orderContactsSchema.nullable(),
    sellerContacts: orderContactsSchema.nullable(),
    sellerContactHint: z.string().nullable(),
  })
  .strict()
  .refine((order) => order.role !== 'buyer' || order.sellerNote === null, {
    message: 'A buyer cannot receive the private seller note',
  })
  .refine(
    (order) =>
      (order.status === 'COMPLETED') === (order.completedAt !== null) &&
      (order.status === 'FAILED') === (order.failedAt !== null) &&
      (order.status === 'FAILED') === (order.failReason !== null) &&
      (order.status === 'FAILED' || order.faultSide === null) &&
      (order.status === 'ACTIVE' || !order.reviewRequired) &&
      (order.adminReviewReason == null ||
        (order.role === 'admin' && order.reviewRequired)),
    { message: 'Inconsistent order outcome' },
  );

export const orderReceiptDataSchema = z
  .object({
    publicId: orderSummaryFields.publicId,
    dealCode: orderSummaryFields.dealCode,
    workTitle: orderSummaryFields.workTitle,
    sellerNameSnapshot: z.string().min(1).max(160),
    amountMinor: amountMinorSchema,
    currency: currencySchema,
    source: z.enum(ORDER_SOURCES),
    completedAt: isoDateTimeSchema,
    coverImageUrl: orderCoverSchema,
  })
  .strict();
export type OrderReceiptData = z.infer<typeof orderReceiptDataSchema>;

export const ordersListResponseSchema = z
  .object({
    orders: z.array(orderSummarySchema).max(50),
    nextCursor: publicIdSchema.nullable(),
  })
  .strict();

export const adminReviewOrdersResponseSchema = ordersListResponseSchema
  .extend({
    orders: z
      .array(
        orderSummarySchema.extend({
          role: z.literal('admin'),
          status: z.literal('ACTIVE'),
        }),
      )
      .max(50),
  })
  .strict();

export const reportSchema = z
  .object({
    id: uuidSchema,
    orderPublicId: publicIdSchema,
    reason: z.enum(REPORT_REASONS),
    text: z.string().max(1000).nullable(),
    status: z.enum(REPORT_STATUSES),
    createdAt: isoDateTimeSchema,
    resolvedAt: isoDateTimeSchema.nullable(),
  })
  .strict();

export const adminReportSchema = reportSchema
  .extend({
    reporterRole: z.enum(['buyer', 'seller']),
    adminNote: z.string().max(2000).nullable(),
  })
  .strict();

export const adminReportsResponseSchema = z
  .object({
    reports: z.array(adminReportSchema).max(50),
    nextCursor: uuidSchema.nullable(),
  })
  .strict();

export const createdListingSchema = z
  .object({
    id: uuidSchema,
    status: listingStatusSchema,
    type: listingTypeSchema,
    contactWindowHours: contactWindowHoursSchema,
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema.nullable(),
  })
  .strict();

export const authorCancelledListingSchema = z
  .object({
    id: uuidSchema,
    status: z.literal('CANCELLED'),
    cancelReason: z.literal('AUTHOR_WITHDREW'),
  })
  .strict();

export const adminRemovedListingSchema = z
  .object({
    id: uuidSchema,
    status: z.literal('CANCELLED'),
    cancelReason: z.literal('ADMIN_REMOVED'),
  })
  .strict();

export const placeBidResponseSchema = z
  .object({
    bid: z
      .object({
        id: uuidSchema,
        amountMinor: amountMinorSchema,
        createdAt: isoDateTimeSchema,
        participantLabel: z.string().regex(/^Участник \d+$/),
      })
      .strict(),
    lot: publicLotSchema,
  })
  .strict()
  .refine((response) => response.lot.type === 'AUCTION', {
    message: 'A bid requires an auction lot',
  });

export const purchaseResponseSchema = z
  .object({
    order: z
      .object({
        publicId: publicIdSchema,
        dealCode: z.string().regex(/^\d{6}$/),
        status: orderStatusSchema,
        source: z.literal('FIXED_PURCHASE'),
        amountMinor: amountMinorSchema,
        currency: currencySchema,
        activatedAt: isoDateTimeSchema,
        contactDeadlineAt: isoDateTimeSchema,
        buyerComment: z.string().max(500).nullable(),
      })
      .strict(),
    lot: publicLotSchema,
  })
  .strict()
  .refine(
    ({ order, lot }) =>
      lot.type === 'FIXED' &&
      lot.currency === order.currency &&
      lot.priceMinor === order.amountMinor,
    { message: 'Fixed purchase must match the confirmed listing price' },
  );

export type AdminRemoveListingRequest = z.infer<
  typeof adminRemoveListingRequestSchema
>;
export type CreateListingRequest = z.infer<typeof createListingRequestSchema>;
export type PlaceBidRequest = z.infer<typeof placeBidRequestSchema>;
export type PurchaseRequest = z.infer<typeof purchaseRequestSchema>;
export type PublicLot = z.infer<typeof publicLotSchema>;
export type OrderSummary = z.infer<typeof orderSummarySchema>;
export type OrderDetail = z.infer<typeof orderDetailSchema>;
export type OrdersListQuery = z.infer<typeof ordersListQuerySchema>;
export type FailOrderRequest = z.infer<typeof failOrderRequestSchema>;
export type AdminOrderOutcomeRequest = z.infer<
  typeof adminOrderOutcomeRequestSchema
>;
export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;
export type ResolveReportRequest = z.infer<typeof resolveReportRequestSchema>;
export type Report = z.infer<typeof reportSchema>;
export type AdminReport = z.infer<typeof adminReportSchema>;
