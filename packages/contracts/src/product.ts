import { z } from 'zod';
import { mediaAssetSchema } from './media';
import { type ProductStatus, productStatusSchema } from './enums';
import { isoDateTimeSchema, uuidSchema } from './primitives';
import { contentVersionSchema, versionRequestSchema } from './seller-profile';
import { storyBlockSchema } from './story';

export const WORK_PHOTO_LIMITS = { maxPhotos: 10 } as const;
export function isEditableProductStatus(status: ProductStatus): boolean {
  return status === 'DRAFT';
}
const text = (limit: number) => z.string().trim().min(1).max(limit).nullable();
const fields = z.object({
  categoryId: uuidSchema.nullable(),
  title: text(200),
  story: text(10000),
  technique: text(2000),
  materials: text(2000),
  dimensions: text(240),
  year: z.number().int().min(0).max(9999).nullable(),
  condition: text(120),
  uniqueness: text(240),
  provenance: text(5000),
  deliveryInfo: text(4000),
});
export const productWriteRequestSchema = fields
  .partial()
  .extend({
    draftId: uuidSchema
      .refine((value) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          value,
        ),
      )
      .optional(),
  })
  .strict();
export const productUpdateRequestSchema = fields
  .partial()
  .merge(versionRequestSchema)
  .strict();
export const productSchema = fields
  .extend({
    id: uuidSchema,
    publicId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
    sellerProfileId: uuidSchema,
    status: productStatusSchema,
    contentVersion: contentVersionSchema,
    publicationReady: z.boolean(),
    publishedAt: isoDateTimeSchema.nullable(),
    images: z.array(mediaAssetSchema).max(WORK_PHOTO_LIMITS.maxPhotos),
    storyImages: z.array(mediaAssetSchema),
    storyBlocks: z.array(storyBlockSchema),
    lastModerationReason: z.string().nullable(),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .strict();
export const productResponseSchema = z
  .object({ product: productSchema })
  .strict();
export const workModerationRequestSchema = versionRequestSchema
  .extend({
    status: z.enum(['APPROVED', 'DRAFT', 'ARCHIVED']),
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();
export type Product = z.infer<typeof productSchema>;
export type ProductWriteRequest = z.infer<typeof productWriteRequestSchema>;
export type ProductUpdateRequest = z.infer<typeof productUpdateRequestSchema>;
export type WorkModerationInput = z.infer<typeof workModerationRequestSchema>;
