import type { Product } from '@bidplace/contracts';

export const draftId = '11111111-1111-4111-8111-111111111111';
export const draftCategoryId = '33333333-3333-4333-8333-333333333333';
const date = '2026-09-27T00:00:00.000Z';
export function draftWork(overrides: Partial<Product> = {}): Product {
  return {
    id: draftId,
    publicId: 'draftwork01',
    sellerProfileId: '44444444-4444-4444-8444-444444444444',
    categoryId: draftCategoryId,
    title: 'Saved title',
    story: null,
    technique: null,
    materials: null,
    dimensions: null,
    year: null,
    condition: null,
    uniqueness: null,
    provenance: null,
    deliveryInfo: null,
    status: 'DRAFT',
    contentVersion: 0,
    publicationReady: false,
    publishedAt: null,
    images: [
      {
        id: '55555555-5555-4555-8555-555555555555',
        kind: 'WORK_PHOTO',
        state: 'READY',
        position: 0,
        previewUrl: '/api/images/55555555-5555-4555-8555-555555555555',
        fullUrl: null,
        width: 120,
        height: 120,
      },
    ],
    storyImages: [],
    storyBlocks: [],
    lastModerationReason: null,
    createdAt: date,
    updatedAt: date,
    ...overrides,
  };
}
