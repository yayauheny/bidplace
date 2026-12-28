import { BadRequestException } from '@nestjs/common';
import type { MediaAsset, MediaObject, Prisma } from '@bidplace/database';

export type MediaScope =
  | { kind: 'work'; workId: string }
  | { kind: 'author'; authorId: string };
export const MEDIA_PIPELINE_VERSION = 'p2';

function scopeWhere(scope: MediaScope): Prisma.MediaAssetWhereInput {
  return scope.kind === 'author'
    ? { authorId: scope.authorId }
    : { workId: scope.workId };
}
function usedMediaWhere(): Prisma.MediaAssetWhereInput {
  return {
    state: 'READY',
    OR: [
      { kind: 'AVATAR' },
      { kind: 'WORK_PHOTO' },
      { kind: 'STORY_PHOTO', storyBlocks: { some: {} } },
    ],
  };
}

async function currentAssets(tx: Prisma.TransactionClient, scope: MediaScope) {
  return tx.mediaAsset.findMany({
    where: {
      AND: [
        scopeWhere(scope),
        usedMediaWhere(),
        ...(scope.kind === 'author'
          ? [
              {
                OR: [
                  { kind: 'AVATAR' as const },
                  { work: { status: 'APPROVED' as const, deletedAt: null } },
                ],
              },
            ]
          : []),
      ],
    },
    include: { objects: true },
  });
}

function privateReady(objects: MediaObject[], variant: 'SOURCE' | 'PREVIEW') {
  return objects.find(
    (object) =>
      object.variant === variant &&
      object.tier === 'PRIVATE' &&
      object.state === 'READY',
  );
}

export async function assertStoryMedia(
  tx: Prisma.TransactionClient,
  workId: string,
  ids: readonly string[],
) {
  const uniqueIds = [...new Set(ids)];
  const count = await tx.mediaAsset.count({
    where: {
      id: { in: uniqueIds },
      workId,
      state: 'READY',
      kind: { in: ['WORK_PHOTO', 'STORY_PHOTO'] },
      objects: {
        some: { variant: 'PREVIEW', tier: 'PRIVATE', state: 'READY' },
      },
    },
  });
  if (count !== uniqueIds.length)
    throw new BadRequestException(
      'Story image must belong to this work and be ready',
    );
}

export async function assertReadyMedia(
  tx: Prisma.TransactionClient,
  scope: MediaScope,
): Promise<void> {
  const assets = await currentAssets(tx, scope);
  const required = scope.kind === 'author' ? 'AVATAR' : 'WORK_PHOTO';
  if (
    !assets.some((asset) => asset.kind === required) ||
    assets.some(
      (asset) =>
        !privateReady(asset.objects, 'SOURCE') ||
        !privateReady(asset.objects, 'PREVIEW'),
    )
  )
    throw new BadRequestException('Required images must be ready');
  if (scope.kind === 'work') {
    const references = await tx.workStoryBlock.findMany({
      where: { workId: scope.workId, type: 'IMAGE' },
      select: { mediaAssetId: true },
    });
    if (
      references.some(
        (block) =>
          !block.mediaAssetId ||
          !assets.some((asset) => asset.id === block.mediaAssetId),
      )
    )
      throw new BadRequestException('Required story images must be ready');
  }
}

export async function enqueueMediaRemoval(
  tx: Prisma.TransactionClient,
  object: MediaObject,
  action: 'REVOKE' | 'CLEANUP',
  compensate = false,
): Promise<void> {
  await tx.mediaObject.update({
    where: { id: object.id },
    data: { state: 'DELETE_PENDING' },
  });
  const where = {
    objectId_action_generation: {
      objectId: object.id,
      action,
      generation: object.publicationGeneration,
    },
  };
  const existing = await tx.mediaJob.findUnique({ where });
  if (existing?.state === 'RUNNING' && !compensate) return;
  await tx.mediaJob.upsert({
    where,
    create: {
      objectId: object.id,
      action,
      generation: object.publicationGeneration,
      dedupeKey: action + ':' + object.id,
    },
    update: {
      state: 'PENDING',
      nextAttemptAt: new Date(),
      errorCode: null,
      leaseToken: null,
      leaseUntil: null,
    },
  });
}

async function revokeAsset(tx: Prisma.TransactionClient, asset: MediaAsset) {
  await tx.mediaAsset.update({
    where: { id: asset.id },
    data: { generation: { increment: 1 } },
  });
  const objects = await tx.mediaObject.findMany({
    where: {
      assetId: asset.id,
      tier: 'PUBLIC',
      state: { not: 'DELETED' },
    },
  });
  for (const object of objects) await enqueueMediaRemoval(tx, object, 'REVOKE');
}

/** Called only inside the common trade mutation gate, together with the authority/status change. */
export async function scheduleRevocation(
  tx: Prisma.TransactionClient,
  scope: MediaScope,
): Promise<void> {
  const assets = await tx.mediaAsset.findMany({
    where: { ...scopeWhere(scope), state: { not: 'RETIRED' } },
  });
  for (const asset of assets) await revokeAsset(tx, asset);
}

/** Record immutable public generation and planned variants; jobs produce bytes outside the gate. */
export async function schedulePublication(
  tx: Prisma.TransactionClient,
  scope: MediaScope,
): Promise<void> {
  for (const asset of await currentAssets(tx, scope)) {
    const source = privateReady(asset.objects, 'SOURCE');
    const preview = privateReady(asset.objects, 'PREVIEW');
    if (!source || !preview)
      throw new BadRequestException('Required images must be ready');
    const variants =
      asset.kind === 'AVATAR'
        ? (['PREVIEW'] as const)
        : (['PREVIEW', 'FULL'] as const);
    if (
      variants.every((variant) =>
        asset.objects.some(
          (object) =>
            object.tier === 'PUBLIC' &&
            object.variant === variant &&
            object.publicationGeneration === asset.generation &&
            ['READY', 'PLANNED'].includes(object.state),
        ),
      )
    )
      continue;
    await revokeAsset(tx, asset);
    const generation = asset.generation + 1;
    for (const variant of variants) {
      // PLANNED FULL stores verified input metadata until encoding completes; it is never served.
      const input = variant === 'PREVIEW' ? preview : source;
      await tx.mediaObject.create({
        data: {
          assetId: asset.id,
          tier: 'PUBLIC',
          variant,
          pipelineVersion: MEDIA_PIPELINE_VERSION,
          publicationGeneration: generation,
          objectKey: `assets/${asset.id}/g${generation}/p2/${variant.toLowerCase()}.webp`,
          mimeType: 'image/webp',
          byteLength: input.byteLength,
          width: input.width,
          height: input.height,
          sha256: input.sha256,
          jobs: {
            create: {
              action: 'PUBLISH',
              generation,
              dedupeKey: `publish:${asset.id}:${generation}:${variant}`,
            },
          },
        },
      });
    }
  }
}

export async function retireAsset(
  tx: Prisma.TransactionClient,
  asset: MediaAsset,
): Promise<void> {
  await revokeAsset(tx, asset);
  await tx.mediaAsset.update({
    where: { id: asset.id },
    data: { state: 'RETIRED' },
  });
  const retained = await tx.order.count({
    where: { coverAssetIdSnapshot: asset.id },
  });
  const objects = await tx.mediaObject.findMany({
    where: { assetId: asset.id, tier: 'PRIVATE', state: { not: 'DELETED' } },
  });
  for (const object of objects)
    if (!retained || object.variant !== 'PREVIEW')
      await enqueueMediaRemoval(tx, object, 'CLEANUP');
}
