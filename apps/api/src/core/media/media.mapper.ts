import type { MediaAssetDto } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';

export const mediaAssetSelect = {
  id: true,
  kind: true,
  state: true,
  generation: true,
  position: true,
  objects: {
    where: { state: 'READY', variant: { in: ['SOURCE', 'PREVIEW', 'FULL'] } },
    select: {
      variant: true,
      tier: true,
      publicationGeneration: true,
      publicUrl: true,
      width: true,
      height: true,
    },
  },
} satisfies Prisma.MediaAssetSelect;
type Asset = Prisma.MediaAssetGetPayload<{ select: typeof mediaAssetSelect }>;

export function toMediaAsset(
  asset: Asset | null | undefined,
  visibility: 'private' | 'public',
): MediaAssetDto | null {
  if (!asset || asset.state !== 'READY') return null;
  const objects = asset.objects.filter((object) =>
    visibility === 'private'
      ? object.tier === 'PRIVATE'
      : object.tier === 'PUBLIC' &&
        object.publicationGeneration === asset.generation,
  );
  const preview = objects.find((object) => object.variant === 'PREVIEW');
  const full = objects.find((object) => object.variant === 'FULL');
  const previewUrl =
    visibility === 'private' ? '/api/images/' + asset.id : preview?.publicUrl;
  if (
    !preview ||
    !previewUrl ||
    (visibility === 'public' && asset.kind !== 'AVATAR' && !full?.publicUrl)
  )
    return null;
  // A private editor opens SOURCE bytes; its coordinates must use that object's dimensions.
  const dimensions =
    visibility === 'private'
      ? (objects.find((object) => object.variant === 'SOURCE') ?? preview)
      : preview;
  return {
    id: asset.id,
    kind: asset.kind,
    state: 'READY',
    position: asset.position,
    previewUrl,
    fullUrl: visibility === 'public' ? (full?.publicUrl ?? null) : null,
    width: dimensions.width,
    height: dimensions.height,
  };
}
