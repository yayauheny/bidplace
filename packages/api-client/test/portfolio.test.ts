import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src';
const id = '22222222-2222-4222-8222-222222222222';
const profile = {
  sellerProfile: {
    id,
    userId: id,
    slug: 'author',
    fullName: 'Author',
    country: 'BY',
    city: null,
    discipline: null,
    biography: null,
    telegramUrl: null,
    instagramUrl: null,
    websiteUrl: null,
    publicEmail: null,
    showContactsToBuyer: true,
    avatar: null,
    profilePhotoUrl: null,
    status: 'PENDING_REVIEW',
    contentVersion: 4,
    lastModerationReason: null,
    publicationReady: false,
    createdAt: '2026-10-06T14:14:00.000Z',
    updatedAt: '2026-10-06T14:14:00.000Z',
  },
};
const product = {
  product: {
    id,
    publicId: 'portfolio01',
    sellerProfileId: id,
    categoryId: null,
    title: 'Work',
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
    contentVersion: 0,
    publicationReady: false,
    images: [],
    storyImages: [],
    storyBlocks: [],
    lastModerationReason: null,
    createdAt: '2026-10-06T14:14:00.000Z',
    updatedAt: '2026-10-06T14:14:00.000Z',
  },
};
describe('portfolio client', () => {
  it('requests bounded owner pagination and parses hasMore', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({
        works: [],
        pagination: { page: 2, limit: 20, hasMore: false },
      }),
    );
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl,
    });
    await expect(
      client.portfolio.listCabinetWorks({ page: 2 }),
    ).resolves.toEqual({
      works: [],
      pagination: { page: 2, limit: 20, hasMore: false },
    });
    expect(String(fetchImpl.mock.calls[0]![0])).toContain(
      '/api/author/cabinet/works?page=2&limit=20',
    );
  });
  it('submits the current author version, not a revision token', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json(profile));
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl,
    });
    await expect(
      client.portfolio.submitAuthorApplication(3),
    ).resolves.toMatchObject({
      sellerProfile: { status: 'PENDING_REVIEW', contentVersion: 4 },
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({
      expectedVersion: 3,
    });
  });
  it('preserves a draft id on retry; story uses the shared version and ordered blocks', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('response lost'))
      .mockResolvedValueOnce(Response.json(product))
      .mockResolvedValueOnce(
        Response.json({
          contentVersion: 1,
          blocks: [{ id, position: 0, type: 'HEADING', text: 'Story' }],
        }),
      );
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl,
    });
    const input = { draftId: id, title: 'Work' };
    await expect(client.products.create(input)).rejects.toThrow();
    await client.products.create(input);
    expect(
      fetchImpl.mock.calls
        .slice(0, 2)
        .map((call) => JSON.parse(String(call[1]?.body))),
    ).toEqual([input, input]);
    const blocks = [{ type: 'HEADING' as const, text: 'Story' }];
    await expect(
      client.products.replaceCreation(id, { expectedVersion: 0, blocks }),
    ).resolves.toMatchObject({ contentVersion: 1 });
    expect(JSON.parse(String(fetchImpl.mock.calls[2]![1]?.body))).toEqual({
      expectedVersion: 0,
      blocks,
    });
  });
});
