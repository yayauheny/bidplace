import {
  storyBlockSchema,
  type Product,
  type PortfolioWork,
  type StoryBlock,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { mediaAssetSelect, toMediaAsset } from '../core/media/media.mapper';
import {
  authorOwnerSelect,
  mapPublicAuthor,
  authorCardSelect,
  mapAuthorCard,
} from '../sellers/seller-profile.mapper';

const workScalarSelect = {
  id: true,
  publicId: true,
  authorId: true,
  categoryId: true,
  title: true,
  description: true,
  technique: true,
  materials: true,
  dimensions: true,
  year: true,
  condition: true,
  editionNote: true,
  provenance: true,
  transferInfo: true,
  publishedAt: true,
  status: true,
  contentVersion: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.WorkSelect;
export const workOwnerSelect = {
  ...workScalarSelect,
  author: { select: authorOwnerSelect },
  mediaAssets: {
    where: { state: 'READY' },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: mediaAssetSelect,
  },
  storyBlocks: {
    orderBy: { position: 'asc' },
    select: {
      id: true,
      position: true,
      type: true,
      text: true,
      mediaAssetId: true,
      altText: true,
    },
  },
} satisfies Prisma.WorkSelect;
export type WorkProjection = Prisma.WorkGetPayload<{
  select: typeof workOwnerSelect;
}>;

export function mapStoryBlocks(
  work: Pick<WorkProjection, 'storyBlocks'>,
): StoryBlock[] {
  return work.storyBlocks.map((block) =>
    storyBlockSchema.parse(
      block.type === 'IMAGE'
        ? {
            id: block.id,
            position: block.position,
            type: block.type,
            mediaAssetId: block.mediaAssetId,
            altText: block.altText,
          }
        : {
            id: block.id,
            position: block.position,
            type: block.type,
            text: block.text,
          },
    ),
  );
}
function media(work: WorkProjection, visibility: 'private' | 'public') {
  const images = work.mediaAssets
    .filter((asset) => asset.kind === 'WORK_PHOTO')
    .map((asset) => toMediaAsset(asset, visibility));
  const storyAssets = work.mediaAssets
    .filter(
      (asset) =>
        asset.kind === 'STORY_PHOTO' &&
        (visibility === 'private' ||
          work.storyBlocks.some((block) => block.mediaAssetId === asset.id)),
    )
    .map((asset) => toMediaAsset(asset, visibility));
  return {
    images: images.filter((value) => value !== null),
    storyImages: storyAssets.filter((value) => value !== null),
    ready:
      images.length > 0 &&
      images.every((value) => value !== null) &&
      storyAssets.every((value) => value !== null),
  };
}
const description = (work: WorkProjection) => ({
  id: work.id,
  publicId: work.publicId,
  title: work.title,
  categoryId: work.categoryId,
  story: work.description,
  technique: work.technique,
  materials: work.materials,
  dimensions: work.dimensions,
  year: work.year,
  condition: work.condition,
  uniqueness: work.editionNote,
  provenance: work.provenance,
  deliveryInfo: work.transferInfo,
});
export function mapOwnerWork(
  work: WorkProjection,
  reason: string | null = null,
): Product {
  const { images, storyImages } = media(work, 'private');
  return {
    ...description(work),
    sellerProfileId: work.authorId,
    contentVersion: work.contentVersion,
    status: work.status,
    publicationReady: mapPublicWork(work) !== null,
    publishedAt: work.publishedAt?.toISOString() ?? null,
    images,
    storyImages,
    storyBlocks: mapStoryBlocks(work),
    lastModerationReason: reason,
    createdAt: work.createdAt.toISOString(),
    updatedAt: work.updatedAt.toISOString(),
  };
}
export function mapPublicWork(work: WorkProjection): {
  work: PortfolioWork;
  storyImages: ReturnType<typeof media>['storyImages'];
} | null {
  const { images, storyImages, ready } = media(work, 'public');
  if (
    work.deletedAt ||
    work.status !== 'APPROVED' ||
    !work.title ||
    !work.categoryId ||
    !work.publishedAt ||
    !mapPublicAuthor(work.author) ||
    !ready ||
    !images.length
  )
    return null;
  const ids = new Set([...images, ...storyImages].map((asset) => asset.id));
  if (
    work.storyBlocks.some(
      (block) =>
        block.type === 'IMAGE' &&
        (!block.mediaAssetId || !ids.has(block.mediaAssetId)),
    )
  )
    return null;
  return {
    work: {
      ...description(work),
      title: work.title,
      categoryId: work.categoryId,
      images: [images[0]!, ...images.slice(1)],
      publishedAt: work.publishedAt.toISOString(),
      sharePath: `/works/${work.publicId}`,
    },
    storyImages,
  };
}

// Lists select one cover and no story bodies; the detail query resolves the full gallery.
export const workListSelect = {
  id: true,
  publicId: true,
  title: true,
  categoryId: true,
  publishedAt: true,
  status: true,
  deletedAt: true,
  contentVersion: true,
  updatedAt: true,
  author: { select: authorCardSelect },
  mediaAssets: {
    where: { kind: 'WORK_PHOTO', state: 'READY' },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    take: 1,
    select: mediaAssetSelect,
  },
} satisfies Prisma.WorkSelect;
export type WorkListProjection = Prisma.WorkGetPayload<{
  select: typeof workListSelect;
}>;
export function mapWorkListItem(row: WorkListProjection) {
  const author = mapAuthorCard(row.author);
  const cover = toMediaAsset(row.mediaAssets[0], 'public');
  if (
    !author ||
    !cover ||
    !row.title ||
    !row.categoryId ||
    !row.publishedAt ||
    row.status !== 'APPROVED' ||
    row.deletedAt
  )
    return null;
  const image = {
    id: cover.id,
    previewUrl: cover.previewUrl,
    width: cover.width,
    height: cover.height,
  };
  return {
    author,
    work: {
      id: row.id,
      publicId: row.publicId,
      title: row.title,
      categoryId: row.categoryId,
      images: [image] as [typeof image],
      publishedAt: row.publishedAt.toISOString(),
      sharePath: `/works/${row.publicId}`,
    },
  };
}
