import { portfolioHomeResponseSchema } from '@bidplace/contracts';

export const homeWorkImageId = '10000000-0000-4000-8000-000000000011';
export const homeAuthorPhotoId = '10000000-0000-4000-8000-000000000012';
export const homeAuthorPhotoSlug = 'havoc';
export const homeWorkPublicId = 'newestWork1';
export const homeWorkTitle = 'Желтый сапфир';

export function homeAuthor(overrides?: {
  slug?: string;
  fullName?: string;
  discipline?: string;
  id?: string;
}) {
  const slug = overrides?.slug ?? homeAuthorPhotoSlug;
  return {
    id: overrides?.id ?? '10000000-0000-4000-8000-000000000023',
    slug,
    fullName: overrides?.fullName ?? 'Константин Константинович',
    country: 'Беларусь',
    city: 'Минск',
    discipline: overrides?.discipline ?? 'Керамика',
    profilePhotoUrl: `/api/images/${homeAuthorPhotoId}`,
    sharePath: `/authors/${slug}`,
  };
}

export function homeWorkItem(overrides?: {
  title?: string;
  author?: ReturnType<typeof homeAuthor>;
}) {
  return {
    work: {
      id: '10000000-0000-4000-8000-000000000013',
      publicId: homeWorkPublicId,
      title: overrides?.title ?? homeWorkTitle,
      categoryId: '10000000-0000-4000-8000-000000000014',
      images: [
        {
          id: homeWorkImageId,
          previewUrl: `/api/images/${homeWorkImageId}`,
          width: 264,
          height: 352,
        },
      ],
      publishedAt: '2026-09-01T00:00:00.000Z',
      sharePath: `/works/${homeWorkPublicId}`,
    },
    author:
      overrides?.author ??
      homeAuthor({
        id: '10000000-0000-4000-8000-000000000022',
        slug: 'quantumparadox',
        fullName: 'Анастасия Винова',
      }),
  };
}

export function homePayload(overrides?: {
  newWorks?: Array<ReturnType<typeof homeWorkItem>>;
  newAuthors?: Array<ReturnType<typeof homeAuthor>>;
}) {
  return portfolioHomeResponseSchema.parse({
    newWorks: overrides?.newWorks ?? [homeWorkItem()],
    newAuthors: overrides?.newAuthors ?? [homeAuthor()],
  });
}

/** Shared current Home cards for frost, dock and auth-background acceptance. */
export function homeBackdropPayload(
  options: { title?: string; includeAuthor?: boolean } = {},
) {
  return homePayload({
    newWorks: [
      homeWorkItem({
        title: options.title ?? 'Работа с живым фоном',
        author: homeAuthor({
          id: '10000000-0000-4000-8000-000000000004',
          slug: 'test-author',
          fullName: 'Тестовый автор',
          discipline: 'Живопись',
        }),
      }),
    ],
    newAuthors:
      options.includeAuthor === false
        ? []
        : [
            homeAuthor({
              id: '10000000-0000-4000-8000-000000000006',
              slug: 'frost-author',
              fullName: 'Автор с ореолом',
              discipline: 'Керамика',
            }),
          ],
  });
}

export const homeArtworkSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="264" height="352"><rect width="264" height="352" fill="#c4b7a6"/><rect x="40" y="48" width="184" height="220" fill="#7d6a55"/></svg>`;
export const homePortraitSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112"><rect width="112" height="112" fill="#d7d2cc"/><circle cx="56" cy="44" r="22" fill="#6b645d"/></svg>`;
