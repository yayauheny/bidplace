import { createHash } from 'node:crypto';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { MediaAsset, MediaKind, Prisma } from '@bidplace/database';
import { AppException } from '../errors';
import {
  assertAuthorOwner,
  assertWorkOwner,
  requireEditableAuthor,
  requireEditableWork,
  bumpAuthorVersion,
  bumpWorkVersion,
  staleContent,
  notFound,
} from '../../products/product-write-guard';
import type { MediaScope } from './publication';
import { MEDIA_PIPELINE_VERSION, retireAsset } from './publication';
import type { ProcessedMedia } from '../../images/image-processor';
import { mediaAssetSelect, toMediaAsset } from './media.mapper';
import type { AuthPrincipal, MediaMutationDto } from '@bidplace/contracts';

export type UploadInput = {
  scope: MediaScope;
  kind: MediaKind;
  expectedVersion: number;
  idempotencyKey: string;
  replaceAssetId?: string | undefined;
};
type Actor = Pick<AuthPrincipal, 'sub' | 'sessionVersion'>;
export type MediaQuota = { authorBytes: number; totalBytes: number };

function scopeWhere(scope: MediaScope): Prisma.MediaAssetWhereInput {
  return scope.kind === 'author'
    ? { authorId: scope.authorId, kind: 'AVATAR' }
    : { workId: scope.workId };
}
function requestPrefix(actor: Actor, input: UploadInput) {
  // The actor-scoped key cannot be reused for another operation. The payload binds the resource and CAS.
  return (
    'upload:' +
    createHash('sha256')
      .update(JSON.stringify([actor.sub, input.idempotencyKey]))
      .digest('hex') +
    ':'
  );
}
function requestKey(actor: Actor, input: UploadInput) {
  return (
    requestPrefix(actor, input) +
    input.expectedVersion +
    ':' +
    actor.sessionVersion +
    ':' +
    (input.replaceAssetId ?? '-')
  );
}
function requestDetails(key: string) {
  const [, , version, session, replaceId] = key.split(':');
  return {
    version: Number(version),
    session: Number(session),
    replaceId: replaceId === '-' ? undefined : replaceId,
  };
}
async function owner(
  tx: Prisma.TransactionClient,
  actor: Actor,
  scope: MediaScope,
) {
  if (scope.kind === 'author') {
    const result = await assertAuthorOwner(tx, actor.sub, actor.sessionVersion);
    if (result.id !== scope.authorId) notFound();
    return { authorId: result.id, contentVersion: result.contentVersion };
  }
  const work = await assertWorkOwner(
    tx,
    actor.sub,
    scope.workId,
    actor.sessionVersion,
  );
  return { authorId: work.authorId, contentVersion: work.contentVersion };
}
export async function assertUploadWritable(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: UploadInput,
) {
  if (input.scope.kind === 'author') {
    if (input.kind !== 'AVATAR' || input.replaceAssetId)
      throw new BadRequestException('Invalid avatar upload');
    const author = await requireEditableAuthor(
      tx,
      actor.sub,
      input.expectedVersion,
      actor.sessionVersion,
    );
    if (author.id !== input.scope.authorId) notFound();
    return author.id;
  }
  if (input.kind === 'AVATAR')
    throw new BadRequestException('Invalid work image');
  return (
    await requireEditableWork(
      tx,
      actor.sub,
      input.scope.workId,
      input.expectedVersion,
      actor.sessionVersion,
    )
  ).authorId;
}
export async function findUpload(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: UploadInput,
  checksum: string,
) {
  const current = await owner(tx, actor, input.scope);
  const existing = await tx.mediaJob.findFirst({
    where: {
      action: 'PREPARE',
      dedupeKey: { startsWith: requestPrefix(actor, input) },
    },
    include: { object: { include: { asset: true } } },
  });
  if (!existing) return null;
  const asset = existing.object.asset;
  const original = requestDetails(existing.dedupeKey);
  if (
    existing.inputChecksum !== checksum ||
    asset.kind !== input.kind ||
    original.version !== input.expectedVersion ||
    original.replaceId !== input.replaceAssetId ||
    asset.authorId !== current.authorId ||
    (input.scope.kind === 'work'
      ? asset.workId !== input.scope.workId
      : asset.workId !== null || asset.authorId !== input.scope.authorId)
  )
    staleContent();
  if (
    asset.state === 'RETIRED' ||
    asset.state === 'FAILED' ||
    (asset.state === 'STAGING' && original.session !== actor.sessionVersion)
  )
    staleContent();
  // A new authenticated session can replay the completed same request; a staged upload retains its original authorization.
  return asset;
}

export async function assertUploadCapacity(
  tx: Prisma.TransactionClient,
  input: UploadInput,
  authorId: string,
  sourceBytes: number,
  quota: MediaQuota,
) {
  const existing = await tx.mediaAsset.findMany({
    where: { ...scopeWhere(input.scope), kind: input.kind, state: 'READY' },
    include: {
      objects: {
        where: { tier: 'PRIVATE', variant: 'SOURCE', state: 'READY' },
        select: { byteLength: true },
      },
    },
  });
  const replace = input.replaceAssetId
    ? existing.find((a) => a.id === input.replaceAssetId)
    : input.kind === 'AVATAR'
      ? existing[0]
      : undefined;
  if (input.replaceAssetId && !replace) notFound();
  const limit =
    input.kind === 'AVATAR' ? 1 : input.kind === 'WORK_PHOTO' ? 10 : 5;
  const others = existing.filter((a) => a.id !== replace?.id);
  if (others.length >= limit)
    throw new BadRequestException('Image count limit reached');
  if (
    input.kind === 'WORK_PHOTO' &&
    others.reduce((sum, a) => sum + (a.objects[0]?.byteLength ?? 0), 0) +
      sourceBytes +
      (sourceBytes === 0 ? 1 : 0) >
      20 * 1024 * 1024
  )
    throw new BadRequestException('Gallery image size limit reached');
  // Count actual tracked private master bytes (including in-flight reservations) to bound per-author storage.
  const sourceWhere = {
    tier: 'PRIVATE',
    variant: 'SOURCE',
    OR: [
      { state: { in: ['PLANNED', 'READY', 'DELETE_PENDING'] } },
      {
        state: 'DELETED',
        jobs: { some: { action: 'CLEANUP', state: { not: 'DONE' } } },
      },
    ],
  } satisfies Prisma.MediaObjectWhereInput;
  const reservation = sourceBytes || 1;
  const authorStorage = await tx.mediaObject.aggregate({
    where: { ...sourceWhere, asset: { authorId } },
    _sum: { byteLength: true },
  });
  if ((authorStorage._sum.byteLength ?? 0) + reservation > quota.authorBytes)
    throw new PayloadTooLargeException('Author storage limit reached');
  const totalStorage = await tx.mediaObject.aggregate({
    where: sourceWhere,
    _sum: { byteLength: true },
  });
  if ((totalStorage._sum.byteLength ?? 0) + reservation > quota.totalBytes)
    throw new PayloadTooLargeException('Media storage limit reached');
  return (
    replace?.position ??
    (input.kind === 'WORK_PHOTO'
      ? Math.max(-1, ...existing.map((a) => a.position ?? -1)) + 1
      : null)
  );
}

export async function reserveUpload(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: UploadInput,
  checksum: string,
  media: ProcessedMedia[],
  quota: MediaQuota,
): Promise<MediaAsset> {
  const replay = await findUpload(tx, actor, input, checksum);
  if (replay) {
    if (replay.state === 'STAGING')
      await assertUploadWritable(tx, actor, input);
    return replay;
  }
  const authorId = await assertUploadWritable(tx, actor, input);
  const source = media.find((item) => item.variant === 'SOURCE');
  if (!source) throw new Error('Missing prepared source');
  const position = await assertUploadCapacity(
    tx,
    input,
    authorId,
    source.bytes.length,
    quota,
  );
  const asset = await tx.mediaAsset.create({
    data: {
      authorId,
      workId: input.scope.kind === 'work' ? input.scope.workId : null,
      kind: input.kind,
      position,
    },
  });
  for (const image of media) {
    await tx.mediaObject.create({
      data: {
        assetId: asset.id,
        variant: image.variant,
        tier: 'PRIVATE',
        pipelineVersion: MEDIA_PIPELINE_VERSION,
        publicationGeneration: 0,
        objectKey: `assets/${asset.id}/${image.variant === 'SOURCE' ? 'source.' + image.extension : 'p2/preview.webp'}`,
        mimeType: image.mimeType,
        byteLength: image.bytes.length,
        sha256: image.sha256,
        width: image.width,
        height: image.height,
        jobs: {
          create: {
            action: 'PREPARE',
            generation: 0,
            dedupeKey:
              image.variant === 'SOURCE'
                ? requestKey(actor, input)
                : 'preview:' + asset.id,
            inputChecksum: image.variant === 'SOURCE' ? checksum : null,
          },
        },
      },
    });
  }
  return asset;
}

export async function finalizeUpload(
  tx: Prisma.TransactionClient,
  assetId: string,
): Promise<void> {
  const asset = await tx.mediaAsset.findUnique({
    where: { id: assetId },
    include: {
      author: { select: { userId: true } },
      objects: { include: { jobs: { where: { action: 'PREPARE' } } } },
    },
  });
  if (!asset || asset.state !== 'STAGING') return;
  const source = asset.objects.find(
    (o) =>
      o.tier === 'PRIVATE' && o.variant === 'SOURCE' && o.state === 'READY',
  );
  const preview = asset.objects.find(
    (o) =>
      o.tier === 'PRIVATE' && o.variant === 'PREVIEW' && o.state === 'READY',
  );
  const key = source?.jobs[0]?.dedupeKey;
  if (!source || !preview || !key) return;
  const { version, session, replaceId } = requestDetails(key);
  const actor = { sub: asset.author.userId, sessionVersion: session };
  const scope: MediaScope = asset.workId
    ? { kind: 'work', workId: asset.workId }
    : { kind: 'author', authorId: asset.authorId };
  let replacement: MediaAsset | null = null;
  try {
    await assertUploadWritable(tx, actor, {
      scope,
      kind: asset.kind,
      expectedVersion: version,
      idempotencyKey: '',
      replaceAssetId: replaceId,
    });
    if (replaceId || asset.kind === 'AVATAR') {
      replacement = await tx.mediaAsset.findFirst({
        where: {
          ...scopeWhere(scope),
          kind: asset.kind,
          state: 'READY',
          ...(replaceId ? { id: replaceId } : {}),
        },
      });
      if (replaceId && !replacement) staleContent();
    }
  } catch (error) {
    if (!(error instanceof AppException)) throw error;
    await retireAsset(tx, asset);
    return;
  }
  if (replacement) {
    // Replace gallery/story references atomically before retiring the old bytes.
    if (asset.workId)
      await tx.workStoryBlock.updateMany({
        where: { workId: asset.workId, mediaAssetId: replacement.id },
        data: { mediaAssetId: asset.id },
      });
    await retireAsset(tx, replacement);
  }
  await tx.mediaAsset.update({
    where: { id: asset.id },
    data: { state: 'READY' },
  });
  if (scope.kind === 'work') await bumpWorkVersion(tx, scope.workId, version);
  else await bumpAuthorVersion(tx, scope.authorId, version);
}

export async function uploadResult(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: UploadInput,
  assetId: string,
): Promise<MediaMutationDto> {
  const current = await owner(tx, actor, input.scope);
  const asset = toMediaAsset(
    await tx.mediaAsset.findUnique({
      where: { id: assetId },
      select: mediaAssetSelect,
    }),
    'private',
  );
  // A replay must not give a stale editor a newer write token after another edit.
  if (!asset || current.contentVersion !== input.expectedVersion + 1)
    staleContent();
  return { contentVersion: current.contentVersion, asset };
}
