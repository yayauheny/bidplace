import { randomUUID } from 'node:crypto';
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
    include: { objects: { where: { state: { not: 'DELETED' } } } },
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

type RemovalTarget = Pick<MediaObject, 'id' | 'publicationGeneration'>;
const BULK_ROWS = 500;

/**
 * Existing object identities are immutable. Re-arm only their exact removal jobs;
 * ordinary hide/delete never steals an active removal lease, but a stale writer
 * must compensate even after the earlier removal was claimed or completed.
 */
async function enqueueRemovals(
  tx: Prisma.TransactionClient,
  objects: RemovalTarget[],
  action: 'REVOKE' | 'CLEANUP',
  compensate = false,
): Promise<void> {
  if (!objects.length) return;
  const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT now() AS now`;
  for (let offset = 0; offset < objects.length; offset += BULK_ROWS) {
    const batch = objects.slice(offset, offset + BULK_ROWS);
    await tx.mediaObject.updateMany({
      where: { id: { in: batch.map((object) => object.id) } },
      data: { state: 'DELETE_PENDING' },
    });
    await tx.mediaJob.createMany({
      data: batch.map((object) => ({
        objectId: object.id,
        action,
        generation: object.publicationGeneration,
        dedupeKey: action + ':' + object.id,
      })),
      skipDuplicates: true,
    });
    // Group exact object/generation pairs rather than broadening the job identity.
    const byGeneration = new Map<number, string[]>();
    for (const object of batch) {
      const ids = byGeneration.get(object.publicationGeneration) ?? [];
      ids.push(object.id);
      byGeneration.set(object.publicationGeneration, ids);
    }
    await tx.mediaJob.updateMany({
      where: {
        action,
        OR: [...byGeneration].map(([generation, ids]) => ({
          generation,
          objectId: { in: ids },
        })),
        ...(compensate ? {} : { state: { not: 'RUNNING' } }),
      },
      data: {
        state: 'PENDING',
        nextAttemptAt: clock!.now,
        errorCode: null,
        leaseToken: null,
        leaseUntil: null,
      },
    });
  }
}

export function enqueueMediaRemoval(
  tx: Prisma.TransactionClient,
  object: MediaObject,
  action: 'REVOKE' | 'CLEANUP',
  compensate = false,
): Promise<void> {
  return enqueueRemovals(tx, [object], action, compensate);
}

async function revokeAssets(
  tx: Prisma.TransactionClient,
  where: Prisma.MediaAssetWhereInput,
) {
  await tx.mediaAsset.updateMany({
    where,
    data: { generation: { increment: 1 } },
  });
  const objects = await tx.mediaObject.findMany({
    where: { asset: where, tier: 'PUBLIC', state: { not: 'DELETED' } },
    select: { id: true, publicationGeneration: true },
  });
  await enqueueRemovals(tx, objects, 'REVOKE');
}

/** Called only inside the common trade mutation gate, together with the authority/status change. */
export function scheduleRevocation(
  tx: Prisma.TransactionClient,
  scope: MediaScope,
): Promise<void> {
  return revokeAssets(tx, { ...scopeWhere(scope), state: { not: 'RETIRED' } });
}

/** Record immutable public generation and planned variants; jobs produce bytes outside the gate. */
export async function schedulePublication(
  tx: Prisma.TransactionClient,
  scope: MediaScope,
): Promise<void> {
  const assetIds: string[] = [];
  const objects: Prisma.MediaObjectCreateManyInput[] = [];
  const jobs: Prisma.MediaJobCreateManyInput[] = [];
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
    assetIds.push(asset.id);
    const generation = asset.generation + 1;
    for (const variant of variants) {
      // PLANNED FULL stores verified input metadata until encoding completes; it is never served.
      const input = variant === 'PREVIEW' ? preview : source;
      const objectId = randomUUID();
      objects.push({
        id: objectId,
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
      });
      jobs.push({
        objectId,
        action: 'PUBLISH',
        generation,
        dedupeKey: `publish:${asset.id}:${generation}:${variant}`,
      });
    }
  }
  for (let offset = 0; offset < assetIds.length; offset += BULK_ROWS)
    await revokeAssets(tx, {
      id: { in: assetIds.slice(offset, offset + BULK_ROWS) },
    });
  for (let offset = 0; offset < objects.length; offset += BULK_ROWS) {
    await tx.mediaObject.createMany({
      data: objects.slice(offset, offset + BULK_ROWS),
    });
    await tx.mediaJob.createMany({
      data: jobs.slice(offset, offset + BULK_ROWS),
    });
  }
}

async function retireAssets(
  tx: Prisma.TransactionClient,
  where: Prisma.MediaAssetWhereInput,
) {
  // Select before changing state. Keep the exact retained receipt preview, if any.
  const objects = await tx.mediaObject.findMany({
    where: {
      asset: where,
      tier: 'PRIVATE',
      state: { not: 'DELETED' },
      OR: [
        { variant: { not: 'PREVIEW' } },
        { asset: { orders: { none: {} } } },
      ],
    },
    select: { id: true, publicationGeneration: true },
  });
  await revokeAssets(tx, where);
  await tx.mediaAsset.updateMany({ where, data: { state: 'RETIRED' } });
  await enqueueRemovals(tx, objects, 'CLEANUP');
}

export function retireAsset(
  tx: Prisma.TransactionClient,
  asset: MediaAsset,
): Promise<void> {
  return retireAssets(tx, { id: asset.id });
}

/** Explicit draft submission abandons unattached uploads, never another work's draft or a ready image. */
export function retireStagingAssets(
  tx: Prisma.TransactionClient,
  scope: MediaScope,
): Promise<void> {
  return retireAssets(tx, {
    ...scopeWhere(scope),
    state: 'STAGING',
    ...(scope.kind === 'author' ? { kind: 'AVATAR' } : {}),
  });
}
