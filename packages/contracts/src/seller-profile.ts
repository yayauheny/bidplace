import { z } from 'zod';
import { sellerStatusSchema } from './enums';
import { mediaAssetSchema, mediaUrlSchema } from './media';
import { isCountryCode } from './countries';
import {
  httpsUrlSchema,
  isoDateTimeSchema,
  slugSchema,
  uuidSchema,
} from './primitives';

export const sellerTelegramHandleSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^(?:@[A-Za-z0-9_]{5,32}|https:\/\/t\.me\/[A-Za-z0-9_]{5,32})$/);
export const sellerInstagramHandleSchema = z
  .string()
  .trim()
  .min(1)
  .regex(
    /^(?:@[A-Za-z0-9._]{1,30}|https:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._]{1,30})$/,
  );
export const sellerDisciplineSchema = z.string().trim().min(1).max(160);
export const sellerPublicUrlSchema = httpsUrlSchema.refine((value) => {
  try {
    const url = new URL(value);
    return value.length <= 255 && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Invalid public HTTPS URL');
export const sellerPublicEmailSchema = z
  .string()
  .trim()
  .email('Введите корректный email')
  .max(254)
  .transform((value) => value.toLowerCase());
export const contentVersionSchema = z.number().int().min(0).max(2147483647);
export const versionRequestSchema = z
  .object({ expectedVersion: contentVersionSchema })
  .strict();
const text = (limit: number) => z.string().trim().min(1).max(limit).nullable();
const fields = z.object({
  fullName: text(160),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .refine(isCountryCode, 'Укажите страну')
    .nullable(),
  city: text(160),
  discipline: sellerDisciplineSchema.nullable(),
  biography: text(5000),
  telegramUrl: sellerPublicUrlSchema.nullable(),
  instagramUrl: sellerPublicUrlSchema.nullable(),
  websiteUrl: sellerPublicUrlSchema.nullable(),
  publicEmail: sellerPublicEmailSchema.nullable(),
});
export const sellerProfileCreateRequestSchema = fields.partial().strict();
export const sellerProfileUpdateRequestSchema = fields
  .partial()
  .merge(versionRequestSchema)
  .strict();
export const sellerProfileSchema = fields
  .extend({
    showContactsToBuyer: z.boolean(),
    id: uuidSchema,
    userId: uuidSchema,
    slug: slugSchema.nullable(),
    status: sellerStatusSchema,
    contentVersion: contentVersionSchema,
    avatar: mediaAssetSchema.nullable(),
    profilePhotoUrl: mediaUrlSchema.nullable(),
    lastModerationReason: z.string().nullable(),
    publicationReady: z.boolean(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .strict();
export const sellerProfileResponseSchema = z
  .object({ sellerProfile: sellerProfileSchema })
  .strict();
export const authorModerationRequestSchema = versionRequestSchema
  .extend({
    status: z.enum(['APPROVED', 'DRAFT', 'SUSPENDED']),
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();
export type SellerProfile = z.infer<typeof sellerProfileSchema>;
export type SellerProfileCreateRequest = z.infer<
  typeof sellerProfileCreateRequestSchema
>;
export type SellerProfileUpdateRequest = z.infer<
  typeof sellerProfileUpdateRequestSchema
>;
export type SellerProfileResponse = z.infer<typeof sellerProfileResponseSchema>;
export type AuthorModerationInput = z.infer<
  typeof authorModerationRequestSchema
>;
