import { z } from 'zod';
import { idempotencyKeySchema } from './auth';
import { orderDetailSchema } from './commerce';
import { userRoleSchema, userStatusSchema } from './enums';
import { isoDateTimeSchema, uuidSchema } from './primitives';
import {
  authorModerationRequestSchema,
  sellerProfileSchema,
} from './seller-profile';
import { productSchema, workModerationRequestSchema } from './product';

function requireLimitingReason(
  input: { status: string; reason?: string | undefined },
  context: z.RefinementCtx,
) {
  if (input.status !== 'APPROVED' && !input.reason)
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['reason'],
      message: 'Укажите причину',
    });
}
export const adminSellerStatusUpdateRequestSchema =
  authorModerationRequestSchema.superRefine(requireLimitingReason);
export const adminProductStatusUpdateRequestSchema =
  workModerationRequestSchema.superRefine(requireLimitingReason);
export type AdminSellerStatusUpdateRequest = z.infer<
  typeof adminSellerStatusUpdateRequestSchema
>;
export type AdminProductStatusUpdateRequest = z.infer<
  typeof adminProductStatusUpdateRequestSchema
>;

export const adminUsersLookupQuerySchema = z
  .object({
    email: z
      .string()
      .trim()
      .email('Введите корректный email')
      .max(255)
      .transform((value) => value.toLowerCase()),
  })
  .strict();
export const adminUserSchema = z
  .object({
    id: uuidSchema,
    email: z.string().email(),
    displayName: z.string().min(1).nullable(),
    role: userRoleSchema,
    status: userStatusSchema,
    tradeBlockedAt: isoDateTimeSchema.nullable(),
    tradeBlockReason: z.string().max(255).nullable(),
  })
  .strict();
export const adminUsersLookupResponseSchema = z
  .object({ users: z.array(adminUserSchema).max(1) })
  .strict();
export const adminUserStatusUpdateRequestSchema = z
  .object({
    status: z.enum(['active', 'banned']),
    reason: z.string().trim().min(1, 'Укажите причину').max(2000),
  })
  .strict();
export const adminUserTradeBlockRequestSchema = z
  .object({
    blocked: z.boolean(),
    reason: z.string().trim().min(1, 'Укажите причину').max(255),
  })
  .strict();
export const adminUserRevokeSessionsRequestSchema = z
  .object({
    reason: z.string().trim().min(1, 'Укажите причину').max(2000),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export const adminUserStatusResponseSchema = adminUserSchema;
export const adminUserCardSchema = adminUserSchema;
export type AdminUsersLookupQuery = z.infer<typeof adminUsersLookupQuerySchema>;
export type AdminUser = z.infer<typeof adminUserSchema>;
export type AdminUsersLookupResponse = z.infer<
  typeof adminUsersLookupResponseSchema
>;
export type AdminUserStatusUpdateRequest = z.infer<
  typeof adminUserStatusUpdateRequestSchema
>;
export type AdminUserTradeBlockRequest = z.infer<
  typeof adminUserTradeBlockRequestSchema
>;
export type AdminUserRevokeSessionsRequest = z.infer<
  typeof adminUserRevokeSessionsRequestSchema
>;
export const adminOkResponseSchema = z.object({ ok: z.literal(true) }).strict();
// Commerce-only legacy contracts, not registered in Wave 2. Replace with the W3 order/report owner.
export const adminReleaseHoldRequestSchema = z
  .object({ note: z.string().trim().min(1).max(2000) })
  .strict();
export const adminAttentionResponseSchema = z
  .object({
    reportedOrders: z.array(orderDetailSchema),
    unmarkedOrders: z.array(orderDetailSchema),
    blocks: z.array(adminUserSchema),
  })
  .strict();
export type AdminAttentionResponse = z.infer<
  typeof adminAttentionResponseSchema
>;

export const ADMIN_MODERATION_DEFAULT_LIMIT = 50;
export const ADMIN_MODERATION_MAX_LIMIT = 100;
export const ADMIN_MODERATION_MAX_SEARCH = 200;
const moderationStatusSchema = z.enum([
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'SUSPENDED',
  'ARCHIVED',
]);
export const adminModerationFilterSchema = z.enum([
  'ALL',
  ...moderationStatusSchema.options,
]);
export type AdminModerationFilter = z.infer<typeof adminModerationFilterSchema>;
const queueCursorSchema = z
  .object({ updatedAt: isoDateTimeSchema, id: uuidSchema })
  .strict();
const historyCursorSchema = z
  .object({ createdAt: isoDateTimeSchema, id: uuidSchema })
  .strict();
export type AdminQueueCursor = z.infer<typeof queueCursorSchema>;
export type AdminModerationCursor = z.infer<typeof historyCursorSchema>;
function encodeCursor(value: AdminQueueCursor | AdminModerationCursor): string {
  return globalThis
    .btoa(JSON.stringify(value))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}
function decodeCursor<T>(value: string, schema: z.ZodType<T>): T | null {
  if (
    value.length > 512 ||
    !/^[A-Za-z0-9_-]+$/.test(value) ||
    value.length % 4 === 1
  )
    return null;
  try {
    const padded = value + '='.repeat((4 - (value.length % 4)) % 4);
    const decoded = schema.safeParse(
      JSON.parse(
        globalThis.atob(padded.replaceAll('-', '+').replaceAll('_', '/')),
      ),
    );
    return decoded.success ? decoded.data : null;
  } catch {
    return null;
  }
}
export function encodeAdminQueueCursor(cursor: AdminQueueCursor): string {
  return encodeCursor(queueCursorSchema.parse(cursor));
}
export function parseAdminQueueCursor(value: string): AdminQueueCursor | null {
  return decodeCursor(value, queueCursorSchema);
}
export function encodeAdminModerationCursor(
  cursor: AdminModerationCursor,
): string {
  return encodeCursor(historyCursorSchema.parse(cursor));
}
export function parseAdminModerationCursor(
  value: string,
): AdminModerationCursor | null {
  return decodeCursor(value, historyCursorSchema);
}
const moderationLimit = z.coerce
  .number()
  .int()
  .min(1)
  .max(ADMIN_MODERATION_MAX_LIMIT)
  .default(ADMIN_MODERATION_DEFAULT_LIMIT);
export const adminQueueQuerySchema = z
  .object({
    cursor: z
      .string()
      .max(512)
      .refine((value) => parseAdminQueueCursor(value) !== null)
      .optional(),
    limit: moderationLimit,
    filter: adminModerationFilterSchema.default('PENDING_REVIEW'),
    search: z
      .string()
      .trim()
      .max(ADMIN_MODERATION_MAX_SEARCH)
      .optional()
      .transform((value) => value || undefined),
  })
  .strict();
export type AdminQueueQuery = z.output<typeof adminQueueQuerySchema>;
export const adminPrivateThumbnailSchema = z
  .object({
    id: uuidSchema,
    kind: z.enum(['AVATAR', 'WORK_PHOTO', 'STORY_PHOTO']),
    state: z.enum(['STAGING', 'READY', 'FAILED', 'RETIRED']),
    position: z.number().int().nonnegative().nullable(),
  })
  .strict();
const adminAuthorSummarySchema = z
  .object({
    id: uuidSchema,
    fullName: z.string().nullable(),
    slug: z.string().nullable(),
  })
  .strict();
export const adminModerationSummarySchema = z
  .object({
    id: uuidSchema,
    label: z.string().nullable(),
    status: moderationStatusSchema,
    contentVersion: z.number().int().nonnegative(),
    updatedAt: isoDateTimeSchema,
    publishedAt: isoDateTimeSchema.nullable(),
    author: adminAuthorSummarySchema.nullable(),
    thumbnail: adminPrivateThumbnailSchema.nullable(),
  })
  .strict();
export const adminModerationSummariesSchema = z
  .object({
    items: z.array(adminModerationSummarySchema),
    nextCursor: z.string().nullable(),
  })
  .strict();
export const adminSellerDetailSchema = z
  .object({ entity: sellerProfileSchema, hasBlockingSale: z.boolean() })
  .strict();
export const adminProductDetailSchema = z
  .object({
    entity: productSchema,
    hasBlockingSale: z.boolean(),
    author: adminAuthorSummarySchema,
    category: z
      .object({ id: uuidSchema, name: z.string().min(1) })
      .strict()
      .nullable(),
  })
  .strict();
export const adminSellerStatusResponseSchema = sellerProfileSchema;
export const adminProductStatusResponseSchema = productSchema;
export const adminHistoryQuerySchema = z
  .object({
    cursor: z
      .string()
      .max(512)
      .refine((value) => parseAdminModerationCursor(value) !== null)
      .optional(),
    limit: moderationLimit,
  })
  .strict();
export type AdminHistoryQuery = z.output<typeof adminHistoryQuerySchema>;
export const adminHistoryResponseSchema = z
  .object({
    events: z.array(
      z
        .object({
          id: uuidSchema,
          createdAt: isoDateTimeSchema,
          actorUserId: uuidSchema.nullable(),
          actor: z.object({ slug: z.string().nullable() }).strict().nullable(),
          action: z.string(),
          oldStatus: z.string().nullable(),
          newStatus: z.string().nullable(),
          reason: z.string().nullable(),
        })
        .strict(),
    ),
    nextCursor: z.string().nullable(),
  })
  .strict();
