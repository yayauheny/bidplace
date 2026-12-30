import { type Page } from '@playwright/test';
import {
  commerceAvailabilitySchema,
  mediaAssetSchema,
  portfolioAuthorCardSchema,
  portfolioAuthorDetailResponseSchema,
  portfolioAuthorsResponseSchema,
  portfolioWorkDetailResponseSchema,
  portfolioWorkListItemSchema,
  publicLotSchema,
} from '@bidplace/contracts';

// Deterministic layout/motion fixtures, not a bypass of the actual public DTO.
// Real publication, media access and commerce journeys use the DB-backed suites.
export const MOTION_WORK_PUBLIC_ID = 'daliEstate1';
const categoryId = '10000000-0000-4000-8000-000000000099';
const avatarId = '10000000-0000-4000-8000-000000000057';
const avatarUrl = `/api/images/${avatarId}`;
const publishedAt = '2026-09-16T00:00:00.000Z';

function authorCard(slug: string, discipline: string) {
  return portfolioAuthorCardSchema.parse({
    id: '10000000-0000-4000-8000-000000000014',
    slug,
    fullName: 'Анна Морозова',
    country: 'BY',
    city: 'Минск',
    discipline,
    profilePhotoUrl: avatarUrl,
    sharePath: `/authors/${slug}`,
  });
}

function workImage(id: string, position: number) {
  return mediaAssetSchema.parse({
    id,
    kind: 'WORK_PHOTO',
    state: 'READY',
    position,
    previewUrl: `/api/images/${id}`,
    fullUrl: null,
    width: 390,
    height: 520,
  });
}

function cardItems(
  count: number,
  author: ReturnType<typeof authorCard>,
  titlePrefix: string,
) {
  return Array.from({ length: count }, (_, index) => {
    const suffix = String(index + 1).padStart(12, '0');
    const id = `30000000-0000-4000-8000-${suffix}`;
    const publicId = `motionWork${index + 1}`;
    return portfolioWorkListItemSchema.parse({
      work: {
        id: `20000000-0000-4000-8000-${suffix}`,
        publicId,
        title: `${titlePrefix} ${index + 1}`,
        categoryId,
        images: [
          { id, previewUrl: `/api/images/${id}`, width: 366, height: 488 },
        ],
        publishedAt,
        sharePath: `/works/${publicId}`,
      },
      author,
    });
  });
}

async function mockPublicChrome(page: Page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 401, json: { message: 'Unauthorized' } }),
  );
  await page.route('**/api/categories', (route) =>
    route.fulfill({ json: { categories: [] } }),
  );
  await page.route('**/api/portfolio/facets', (route) =>
    route.fulfill({
      json: { materials: [], cities: ['Минск'], tags: ['Живопись'] },
    }),
  );
}

async function mockImages(page: Page, avatarColor: string, workColor: string) {
  await page.route('**/api/images/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body:
        new URL(route.request().url()).pathname === avatarUrl
          ? `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112"><rect width="112" height="112" fill="${avatarColor}"/></svg>`
          : `<svg xmlns="http://www.w3.org/2000/svg" width="366" height="488"><rect width="366" height="488" fill="${workColor}"/></svg>`,
    }),
  );
}

export async function mockMotionWork(
  page: Page,
  {
    story,
    heading,
    related = 0,
    sale = false,
  }: {
    story: string;
    heading?: string;
    related?: number;
    sale?: boolean;
  },
) {
  const card = authorCard('motion-author', 'Живопись');
  const detail = portfolioWorkDetailResponseSchema.parse({
    work: {
      id: '20000000-0000-4000-8000-000000000021',
      publicId: MOTION_WORK_PUBLIC_ID,
      title: 'The First Days of Spring in Cadaqués, 1922',
      categoryId,
      story,
      technique: 'Масло',
      materials: 'Холст',
      dimensions: '40x50',
      year: 1922,
      uniqueness: 'Единственный экземпляр',
      condition: null,
      provenance: null,
      deliveryInfo: null,
      images: [
        workImage('30000000-0000-4000-8000-0000000000a1', 0),
        workImage('30000000-0000-4000-8000-0000000000a2', 1),
      ],
      creationStory: {
        blocks: [
          ...(heading
            ? [
                {
                  id: '40000000-0000-4000-8000-0000000000b1',
                  type: 'HEADING',
                  text: heading,
                  position: 0,
                },
              ]
            : []),
          {
            id: '40000000-0000-4000-8000-0000000000b2',
            type: 'PARAGRAPH',
            text: story,
            position: heading ? 1 : 0,
          },
        ],
      },
      storyImages: [],
      publishedAt,
      sharePath: `/works/${MOTION_WORK_PUBLIC_ID}`,
    },
    author: {
      ...card,
      biography: 'Короткая биография.',
      telegramUrl: null,
      instagramUrl: null,
      websiteUrl: null,
      publicEmail: null,
    },
    relatedWorks: cardItems(related, card, 'Другая работа'),
  });
  const availability = commerceAvailabilitySchema.parse({
    auction: false,
    fixed: sale,
  });
  // Only the deal-panel scenario needs a sale. The ordinary header geometry
  // must remain free of a LotPanel, as in the actual portfolio-only surface.
  const now = new Date();
  const lot = sale
    ? publicLotSchema.parse({
        id: '50000000-0000-4000-8000-000000000001',
        type: 'FIXED',
        effectiveStatus: 'LIVE',
        currency: 'BYN',
        priceMinor: 1000,
        minimumBidMinor: null,
        bidStepMinor: null,
        bidCount: 0,
        startsAt: new Date(now.getTime() - 3_600_000).toISOString(),
        endsAt: null,
        contactWindowHours: 24,
        mark: 'BUY',
        serverNow: now.toISOString(),
        viewer: null,
      })
    : null;
  await mockPublicChrome(page);
  await page.route(`**/api/works/${MOTION_WORK_PUBLIC_ID}`, (route) =>
    route.fulfill({ json: detail }),
  );
  await page.route(`**/api/works/${MOTION_WORK_PUBLIC_ID}/lot`, (route) =>
    route.fulfill({ json: lot }),
  );
  await page.route('**/api/commerce/availability', (route) =>
    route.fulfill({ json: availability }),
  );
  await mockImages(page, 'rgb(204,204,204)', 'rgb(136,136,136)');
}

export async function mockMotionAuthor(
  page: Page,
  slug: string,
  {
    works = 0,
    biography = 'Короткая биография для проверки шапки.',
    colored = false,
  }: {
    works?: number;
    biography?: string;
    colored?: boolean;
  } = {},
) {
  const card = authorCard(slug, 'Живопись,Картины,Масло');
  const detail = portfolioAuthorDetailResponseSchema.parse({
    author: {
      ...card,
      biography,
      telegramUrl: 'https://t.me/anna',
      instagramUrl: 'https://instagram.com/anna',
      websiteUrl: 'https://anna.example',
      publicEmail: null,
    },
    works: cardItems(works, card, 'Работа'),
    pagination: { page: 1, limit: 20, hasMore: false },
  });
  const list = portfolioAuthorsResponseSchema.parse({
    authors: [{ author: card, workCount: works }],
    pagination: { page: 1, limit: 20, hasMore: false },
  });
  await mockPublicChrome(page);
  await page.route(`**/api/authors/${slug}?**`, (route) =>
    route.fulfill({ json: detail }),
  );
  await page.route(`**/api/authors/${slug}`, (route) =>
    route.fulfill({ json: detail }),
  );
  await page.route('**/api/authors?**', (route) =>
    route.fulfill({ json: list }),
  );
  await mockImages(
    page,
    colored ? 'rgb(205,53,24)' : 'rgb(204,204,204)',
    colored ? 'rgb(23,123,196)' : 'rgb(204,204,204)',
  );
}
