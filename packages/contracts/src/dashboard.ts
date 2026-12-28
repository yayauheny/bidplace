import { z } from 'zod';
import { categorySchema } from './category';
import { productSchema, productResponseSchema } from './product';
export const categoryListResponseSchema = z
  .object({ categories: z.array(categorySchema) })
  .strict();
export const sellerProductsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(5000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export const sellerProductListResponseSchema = z
  .object({
    products: z.array(productSchema),
    pagination: z
      .object({
        page: z.number().int().positive(),
        limit: z.number().int().positive(),
        hasMore: z.boolean(),
      })
      .strict(),
  })
  .strict();
export const sellerProductDetailResponseSchema = productResponseSchema;
export type CategoryListResponse = z.infer<typeof categoryListResponseSchema>;
export type SellerProductListResponse = z.infer<
  typeof sellerProductListResponseSchema
>;
export type SellerProductDetailResponse = z.infer<
  typeof sellerProductDetailResponseSchema
>;
