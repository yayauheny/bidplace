import { describe, expect, it } from 'vitest';

import { productSchema } from '../src/product';

describe('Product public ID contract', () => {
  it('accepts stable 11-character work ID for a partial server draft', () => {
    const result = productSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000000',
      publicId: 'daliEstate1',
      sellerProfileId: '00000000-0000-4000-8000-000000000001',
      categoryId: null,
      title: null,
      story: null,
      technique: null,
      materials: null,
      dimensions: null,
      year: null,
      condition: null,
      uniqueness: null,
      provenance: null,
      deliveryInfo: null,
      publishedAt: null,
      status: 'DRAFT',
      images: [],
      storyImages: [],
      storyBlocks: [],
      contentVersion: 0,
      publicationReady: false,
      lastModerationReason: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(result.success).toBe(true);
    if (result.success)
      expect(
        productSchema.safeParse({ ...result.data, publicId: 'short' }).success,
      ).toBe(false);
  });
});
