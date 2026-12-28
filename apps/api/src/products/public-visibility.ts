import type { Prisma } from '@bidplace/database';

// Revocation atomically marks every obsolete PUBLIC object non-ready. Selectors compare
// the object's generation again before exposing a URL; these predicates avoid filtering
// rows after pagination and keep all public metadata hidden until media is available.
const readyVariant = (variant: 'PREVIEW' | 'FULL') => ({
  objects: {
    some: { tier: 'PUBLIC' as const, state: 'READY' as const, variant },
  },
});
const missingWorkVariant = {
  OR: [{ NOT: readyVariant('PREVIEW') }, { NOT: readyVariant('FULL') }],
} satisfies Prisma.MediaAssetWhereInput;
export const publicAuthorWhere = {
  status: 'APPROVED',
  bio: { not: null },
  discipline: { not: null },
  publishedAt: { not: null },
  user: {
    status: 'ACTIVE',
    slug: { not: null },
    emailVerifiedAt: { not: null },
  },
  mediaAssets: {
    some: { kind: 'AVATAR', state: 'READY', ...readyVariant('PREVIEW') },
  },
} satisfies Prisma.AuthorWhereInput;
export const publicWorkWhere = {
  status: 'APPROVED',
  deletedAt: null,
  publishedAt: { not: null },
  author: publicAuthorWhere,
  mediaAssets: {
    some: { kind: 'WORK_PHOTO', state: 'READY', ...readyVariant('PREVIEW') },
    none: { kind: 'WORK_PHOTO', state: 'READY', ...missingWorkVariant },
  },
  storyBlocks: {
    none: {
      type: 'IMAGE',
      OR: [
        { mediaAsset: { is: null } },
        {
          mediaAsset: {
            is: { OR: [{ state: { not: 'READY' } }, missingWorkVariant] },
          },
        },
      ],
    },
  },
} satisfies Prisma.WorkWhereInput;
