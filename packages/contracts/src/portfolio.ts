import { z } from 'zod';
import { paginationQuerySchema } from './pagination';
import { mediaAssetSchema, mediaUrlSchema } from './media';
import { productSchema } from './product';
import { storyBlockSchema } from './story';
import { sellerProfileSchema } from './seller-profile';
import { productStatusSchema } from './enums';
import { isoDateTimeSchema, slugSchema, uuidSchema } from './primitives';

const publicText = z.string().trim().min(1);
const boundedPageQuerySchema = paginationQuerySchema.extend({
  page: z.coerce.number().int().min(1).max(5000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const pageSchema = z
  .object({
    page: z.number().int().positive(),
    limit: z.number().int().min(1).max(100),
    hasMore: z.boolean(),
  })
  .strict();
export const portfolioWorkSchema = productSchema
  .pick({
    id: true,
    publicId: true,
    story: true,
    technique: true,
    materials: true,
    dimensions: true,
    year: true,
    uniqueness: true,
    condition: true,
    provenance: true,
    deliveryInfo: true,
    images: true,
  })
  .extend({
    title: publicText,
    categoryId: uuidSchema,
    images: z.array(mediaAssetSchema).nonempty(),
    publishedAt: isoDateTimeSchema,
    sharePath: z.string().regex(/^\/works\/[A-Za-z0-9_-]{11}$/),
  })
  .strict();
export const portfolioAuthorSchema = sellerProfileSchema
  .pick({
    id: true,
    city: true,
    discipline: true,
    biography: true,
    telegramUrl: true,
    instagramUrl: true,
    websiteUrl: true,
    publicEmail: true,
  })
  .extend({
    slug: slugSchema,
    fullName: publicText,
    country: publicText,
    profilePhotoUrl: mediaUrlSchema,
    sharePath: z.string().regex(/^\/authors\/[a-z0-9]+(?:[-_][a-z0-9]+)*$/),
  })
  .strict();
export const portfolioAuthorCardSchema = portfolioAuthorSchema.pick({
  id: true,
  slug: true,
  fullName: true,
  country: true,
  city: true,
  discipline: true,
  profilePhotoUrl: true,
  sharePath: true,
});
export const portfolioWorkCardSchema = portfolioWorkSchema
  .pick({
    id: true,
    publicId: true,
    title: true,
    categoryId: true,
    publishedAt: true,
    sharePath: true,
  })
  .extend({
    images: z.tuple([
      mediaAssetSchema.pick({
        id: true,
        previewUrl: true,
        width: true,
        height: true,
      }),
    ]),
  })
  .strict();
export const portfolioWorkListItemSchema = z
  .object({ work: portfolioWorkCardSchema, author: portfolioAuthorCardSchema })
  .strict();
export const portfolioWorkDetailResponseSchema = z
  .object({
    work: portfolioWorkSchema.extend({
      creationStory: z.object({ blocks: z.array(storyBlockSchema) }).strict(),
      storyImages: z.array(mediaAssetSchema),
    }),
    author: portfolioAuthorSchema,
    relatedWorks: z.array(portfolioWorkListItemSchema),
  })
  .strict();
export const portfolioWorksQuerySchema = boundedPageQuerySchema
  .extend({
    q: publicText.max(120).optional(),
    category: uuidSchema.optional(),
    categories: z
      .preprocess(
        (v) => (typeof v === 'string' ? v.split(',') : v),
        z.array(uuidSchema).min(1).max(20),
      )
      .optional(),
    author: publicText.max(120).optional(),
    materials: z
      .preprocess(
        (v) => (typeof v === 'string' ? v.split(',') : v),
        z.array(publicText.max(80)).max(20),
      )
      .optional(),
    sort: z.enum(['newest', 'oldest']).default('newest'),
  })
  .strict();
export const portfolioWorksResponseSchema = z
  .object({
    works: z.array(portfolioWorkListItemSchema),
    pagination: pageSchema,
  })
  .strict();
export const portfolioAuthorsQuerySchema = boundedPageQuerySchema
  .extend({
    q: publicText.max(120).optional(),
    tag: publicText.max(160).optional(),
    city: publicText.max(160).optional(),
    sort: z.enum(['name', 'added']).default('added'),
  })
  .strict();
export const portfolioAuthorsResponseSchema = z
  .object({
    authors: z.array(
      z
        .object({
          author: portfolioAuthorCardSchema,
          workCount: z.number().int().nonnegative(),
        })
        .strict(),
    ),
    pagination: pageSchema,
  })
  .strict();
export const portfolioDiscoveryFacetsResponseSchema = z
  .object({
    materials: z.array(publicText),
    cities: z.array(publicText),
    tags: z.array(publicText),
  })
  .strict();
export const portfolioAuthorDetailResponseSchema = z
  .object({
    author: portfolioAuthorSchema,
    works: z.array(portfolioWorkListItemSchema),
    pagination: pageSchema,
  })
  .strict();
export const portfolioHomeResponseSchema = z
  .object({
    newWorks: z.array(portfolioWorkListItemSchema),
    newAuthors: z.array(portfolioAuthorCardSchema),
  })
  .strict();
export const portfolioCabinetWorkSchema = z
  .object({
    id: uuidSchema,
    publicId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
    title: publicText.nullable(),
    status: productStatusSchema,
    contentVersion: z.number().int().nonnegative(),
    publicationReady: z.boolean(),
    updatedAt: isoDateTimeSchema,
    moderationMessage: z.string().nullable(),
    coverImage: mediaAssetSchema.nullable(),
  })
  .strict();
export const portfolioCabinetWorksQuerySchema = boundedPageQuerySchema.strict();
export const portfolioCabinetWorksResponseSchema = z
  .object({
    works: z.array(portfolioCabinetWorkSchema),
    pagination: pageSchema,
  })
  .strict();
export type PortfolioAuthor = z.infer<typeof portfolioAuthorSchema>;
export type PortfolioWork = z.infer<typeof portfolioWorkSchema>;
export type PortfolioWorksQuery = z.output<typeof portfolioWorksQuerySchema>;
export type PortfolioAuthorsQuery = z.output<
  typeof portfolioAuthorsQuerySchema
>;
export type PortfolioCabinetWorksQuery = z.output<
  typeof portfolioCabinetWorksQuerySchema
>;
export type PortfolioCabinetWorksResponse = z.output<
  typeof portfolioCabinetWorksResponseSchema
>;
export type PortfolioDiscoveryFacetsResponse = z.output<
  typeof portfolioDiscoveryFacetsResponseSchema
>;
export type PortfolioWorkDetailResponse = z.infer<
  typeof portfolioWorkDetailResponseSchema
>;
