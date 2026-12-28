import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { MediaObject, Prisma } from '@bidplace/database';
import { SERVER_ENV, type ServerEnv } from '../config';
import { PrismaService, runTradeMutation } from '../database';
import { TickService } from '../tick/tick.service';
import {
  ImageProcessor,
  type ProcessedMedia,
} from '../../images/image-processor';
import {
  MediaObjectStore,
  mediaChecksum,
  type MediaIdentity,
  type StoredMedia,
} from './media-object-store';
import { PublicMediaCache, publicMediaUrl } from './public-media-cache';
import { enqueueMediaRemoval, retireAsset } from './publication';
import { finalizeUpload } from './media-upload';

const LEASE_MS = 120_000;
const REVOKE_VERIFY_DELAY_MS = 60_000;
const STAGING_RETENTION_MS = 24 * 60 * 60 * 1000;
const jobRelations = {
  object: {
    include: {
      asset: {
        include: {
          author: { include: { user: true } },
          work: true,
          storyBlocks: { select: { id: true } },
        },
      },
    },
  },
} satisfies Prisma.MediaJobInclude;
type Job = Prisma.MediaJobGetPayload<{ include: typeof jobRelations }>;
type WriteResult = MediaIdentity & {
  width: number;
  height: number;
  publicUrl: string | null;
};

async function databaseNow(tx: Prisma.TransactionClient) {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT now() AS now`;
  return row!.now;
}
function canPublish(job: Job): boolean {
  const { asset } = job.object;
  return (
    asset.state === 'READY' &&
    asset.generation === job.generation &&
    asset.author.status === 'APPROVED' &&
    asset.author.user.status === 'ACTIVE' &&
    (asset.kind === 'AVATAR' ||
      (asset.work?.status === 'APPROVED' &&
        !asset.work.deletedAt &&
        (asset.kind === 'WORK_PHOTO' || asset.storyBlocks.length > 0)))
  );
}
function eligible(job: Job): boolean {
  const { object, action } = job;
  if (action === 'PREPARE')
    return object.state === 'PLANNED' && object.asset.state === 'STAGING';
  if (action === 'PUBLISH')
    return object.state === 'PLANNED' && canPublish(job);
  return object.state === 'DELETE_PENDING' || object.state === 'DELETED';
}
function needsCompensation(job: Job): boolean {
  const { object } = job;
  if (job.action === 'PUBLISH')
    return (
      !canPublish(job) ||
      object.state === 'DELETE_PENDING' ||
      object.state === 'DELETED'
    );
  // A retired cover might legitimately retain its READY private preview.
  return (
    job.action === 'PREPARE' &&
    (object.state === 'DELETE_PENDING' || object.state === 'DELETED')
  );
}
function due(now: Date): Prisma.MediaJobWhereInput {
  return {
    OR: [
      { state: { in: ['PENDING', 'FAILED'] }, nextAttemptAt: { lte: now } },
      { state: 'RUNNING', leaseUntil: { lte: now } },
    ],
  };
}
function sameIdentity(actual: MediaIdentity | null, expected: MediaIdentity) {
  return (
    actual?.sha256 === expected.sha256 &&
    actual.byteLength === expected.byteLength &&
    actual.mimeType === expected.mimeType
  );
}
const clearLease = { leaseToken: null, leaseUntil: null };
const done = { state: 'DONE' as const, ...clearLease, errorCode: null };

/** Durable, per-object jobs. External reads/writes happen only after a short claim transaction. */
@Injectable()
export class MediaLifecycleService implements OnModuleInit {
  private readonly logger = new Logger(MediaLifecycleService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: MediaObjectStore,
    private readonly cache: PublicMediaCache,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
    @Inject(ImageProcessor) private readonly processor: ImageProcessor,
    private readonly ticks: TickService,
  ) {}
  onModuleInit() {
    this.ticks.register({
      name: 'media',
      run: async (_now, { deadline }) => this.deliverPending(12, deadline),
    });
  }
  async prepareAsset(assetId: string, media: ProcessedMedia[]) {
    const jobs = await this.prisma.mediaJob.findMany({
      where: { action: 'PREPARE', object: { assetId } },
      include: { object: true },
    });
    for (const variant of ['SOURCE', 'PREVIEW'] as const) {
      const job = jobs.find((item) => item.object.variant === variant);
      if (!job) throw new Error('Missing preparation job');
      if (job.state === 'DONE') continue;
      const image = media.find((item) => item.variant === variant);
      if (!image || !(await this.runJob(job.id, image)))
        throw new ServiceUnavailableException(
          'Upload paused; retry with the same file',
        );
    }
    await runTradeMutation(this.prisma, (tx) => finalizeUpload(tx, assetId));
  }
  async deliverPending(
    limit = 8,
    deadline = Date.now() + 20_000,
  ): Promise<number> {
    const now = new Date();
    // Revokes take precedence over preparation/publication. No independent busy retry timer.
    const revokes = await this.prisma.mediaJob.findMany({
      where: { ...due(now), action: 'REVOKE' },
      orderBy: { nextAttemptAt: 'asc' },
      take: Math.max(1, limit - 2),
      select: { id: true },
    });
    const remaining = await this.prisma.mediaJob.findMany({
      where: { ...due(now), action: { not: 'REVOKE' } },
      orderBy: { nextAttemptAt: 'asc' },
      take: Math.max(0, limit - revokes.length),
      select: { id: true },
    });
    const jobs = [...revokes, ...remaining];
    let processed = 0;
    for (const job of jobs) {
      if (Date.now() >= deadline) break;
      if (await this.runJob(job.id, undefined, deadline)) processed++;
    }
    if (Date.now() < deadline) await this.expireStaging(now);
    if (Date.now() < deadline) await this.pruneDeletedPublicObjects(now);
    return processed;
  }
  private claim(id: string, provided: boolean): Promise<Job | null> {
    return runTradeMutation(this.prisma, async (tx) => {
      const now = await databaseNow(tx);
      const job = await tx.mediaJob.findUnique({
        where: { id },
        include: jobRelations,
      });
      if (
        !job ||
        job.state === 'DONE' ||
        (job.state === 'RUNNING' && job.leaseUntil! > now)
      )
        return null;
      if (!provided && job.state !== 'RUNNING' && job.nextAttemptAt > now)
        return null;
      if (!eligible(job)) {
        await tx.mediaJob.update({ where: { id }, data: done });
        if (needsCompensation(job))
          await enqueueMediaRemoval(
            tx,
            job.object,
            job.action === 'PUBLISH' ? 'REVOKE' : 'CLEANUP',
            true,
          );
        return null;
      }
      if (job.action === 'REVOKE' || job.action === 'CLEANUP') {
        const writer = await tx.mediaJob.findFirst({
          where: {
            objectId: job.objectId,
            action: { in: ['PUBLISH', 'PREPARE'] },
            state: 'RUNNING',
            leaseUntil: { gt: now },
          },
          select: { leaseUntil: true },
        });
        if (writer) {
          await tx.mediaJob.update({
            where: { id },
            data: {
              state: 'PENDING',
              nextAttemptAt: writer.leaseUntil!,
              ...clearLease,
            },
          });
          return null;
        }
      }
      return tx.mediaJob.update({
        where: { id },
        data: {
          state: 'RUNNING',
          attemptCount: { increment: 1 },
          leaseToken: randomUUID(),
          leaseUntil: new Date(now.getTime() + LEASE_MS),
        },
        include: jobRelations,
      });
    });
  }
  private async runJob(
    id: string,
    provided?: ProcessedMedia,
    deadline = Date.now() + 90_000,
  ): Promise<boolean> {
    const job = await this.claim(id, Boolean(provided));
    if (!job) return false;
    const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    try {
      if (job.action === 'REVOKE' || job.action === 'CLEANUP') {
        await this.remove(job, signal);
        await this.complete(job);
      } else {
        const result = await this.write(job, signal, provided);
        await this.complete(job, result);
      }
      return true;
    } catch {
      // Never log untrusted upload bytes, raw paths, credentials, or provider response bodies.
      this.logger.warn(
        `Media ${job.action} job ${job.id} failed; retry scheduled`,
      );
      await this.fail(job);
      return false;
    }
  }
  private async fail(job: Job) {
    await runTradeMutation(this.prisma, async (tx) => {
      const current = await tx.mediaJob.findUnique({
        where: { id: job.id },
        include: jobRelations,
      });
      if (!current) return;
      if (needsCompensation(current)) {
        if (current.leaseToken === job.leaseToken)
          await tx.mediaJob.update({ where: { id: job.id }, data: done });
        await enqueueMediaRemoval(
          tx,
          current.object,
          job.action === 'PUBLISH' ? 'REVOKE' : 'CLEANUP',
          true,
        );
        return;
      }
      if (current.leaseToken !== job.leaseToken) return;
      const now = await databaseNow(tx);
      const maximum =
        job.action === 'REVOKE' || job.action === 'CLEANUP'
          ? 60_000
          : 15 * 60_000;
      const delay = Math.min(
        maximum,
        1_000 * 2 ** Math.min(current.attemptCount, 10),
      );
      await tx.mediaJob.update({
        where: { id: job.id },
        data: {
          state: 'FAILED',
          ...clearLease,
          errorCode: 'MEDIA_IO_FAILED',
          nextAttemptAt: new Date(now.getTime() + delay),
        },
      });
    });
  }
  private async complete(job: Job, result?: WriteResult) {
    await runTradeMutation(this.prisma, async (tx) => {
      const current = await tx.mediaJob.findUnique({
        where: { id: job.id },
        include: jobRelations,
      });
      if (!current) return;
      const now = await databaseNow(tx);
      if (result && needsCompensation(current)) {
        // The PUT may have happened after a hide or a successful delete. Re-arm exact-key deletion/purge.
        await enqueueMediaRemoval(
          tx,
          current.object,
          job.action === 'PUBLISH' ? 'REVOKE' : 'CLEANUP',
          true,
        );
        if (current.leaseToken === job.leaseToken)
          await tx.mediaJob.update({ where: { id: job.id }, data: done });
        return;
      }
      if (current.leaseToken !== job.leaseToken || current.leaseUntil! <= now)
        return;
      if (!eligible(current)) return;
      await tx.mediaObject.update({
        where: { id: job.objectId },
        data: result
          ? { ...result, state: 'READY' }
          : { state: 'DELETED', publicUrl: null },
      });
      // A crashed writer can have an ambiguous PUT. Repeat removal once after the
      // bounded external-call window, even if its process never reports completion.
      const verifyRevocation =
        current.object.state === 'DELETE_PENDING' &&
        (job.action === 'REVOKE' || job.action === 'CLEANUP') &&
        (await tx.mediaJob.count({
          where: {
            objectId: job.objectId,
            action: job.action === 'REVOKE' ? 'PUBLISH' : 'PREPARE',
            attemptCount: { gt: current.object.publicUrl ? 1 : 0 },
          },
        })) > 0;
      await tx.mediaJob.update({
        where: { id: job.id },
        data: verifyRevocation
          ? {
              state: 'PENDING',
              ...clearLease,
              errorCode: null,
              nextAttemptAt: new Date(now.getTime() + REVOKE_VERIFY_DELAY_MS),
            }
          : done,
      });
      if (job.action === 'PREPARE')
        await finalizeUpload(tx, current.object.assetId);
    });
  }
  private publicationUrl(object: MediaObject): string {
    if (this.env.MEDIA_STORAGE_PROVIDER === 'local') {
      return `/api/images/${object.assetId}?variant=${object.variant}&generation=${object.publicationGeneration}`;
    }
    return publicMediaUrl(this.env.MEDIA_PUBLIC_BASE_URL!, object.objectKey);
  }
  private async remove(job: Job, signal: AbortSignal) {
    const object = job.object;
    await this.store.delete(object.tier, object.objectKey, signal);
    if (object.tier === 'PUBLIC')
      await this.cache.purge([this.publicationUrl(object)], signal);
  }
  private async sourceFor(
    object: MediaObject,
    variant: 'SOURCE' | 'PREVIEW',
    signal: AbortSignal,
  ) {
    const original = await this.prisma.mediaObject.findFirst({
      where: {
        assetId: object.assetId,
        variant,
        tier: 'PRIVATE',
        state: 'READY',
      },
    });
    if (!original) throw new Error('Private media not prepared');
    const file = await this.store.get('PRIVATE', original.objectKey, signal);
    if (
      !file ||
      !sameIdentity(
        {
          sha256: mediaChecksum(file.bytes),
          byteLength: file.bytes.length,
          mimeType: file.mimeType,
        },
        original,
      )
    )
      throw new Error('Private media verification failed');
    return { file, original };
  }
  private async write(
    job: Job,
    signal: AbortSignal,
    provided?: ProcessedMedia,
  ): Promise<WriteResult> {
    const object = job.object;
    let file: StoredMedia | undefined;
    let result: WriteResult;
    const url = job.action === 'PUBLISH' ? this.publicationUrl(object) : null;
    if (job.action === 'PREPARE') {
      result = {
        sha256: object.sha256,
        byteLength: object.byteLength,
        mimeType: object.mimeType,
        width: object.width,
        height: object.height,
        publicUrl: null,
      };
      if (provided)
        file = { bytes: provided.bytes, mimeType: provided.mimeType };
      else if (object.variant === 'PREVIEW') {
        const { file: source } = await this.sourceFor(object, 'SOURCE', signal);
        const preview = await this.processor.derivative(
          Buffer.from(source.bytes),
          'PREVIEW',
        );
        file = { bytes: preview.bytes, mimeType: preview.mimeType };
      }
    } else if (object.variant === 'FULL') {
      const { file: source } = await this.sourceFor(object, 'SOURCE', signal);
      const full = await this.processor.derivative(
        Buffer.from(source.bytes),
        'FULL',
      );
      file = { bytes: full.bytes, mimeType: full.mimeType };
      result = {
        sha256: full.sha256,
        byteLength: full.bytes.length,
        mimeType: full.mimeType,
        width: full.width,
        height: full.height,
        publicUrl: url,
      };
    } else {
      const { file: preview, original } = await this.sourceFor(
        object,
        'PREVIEW',
        signal,
      );
      file = preview;
      result = {
        sha256: original.sha256,
        byteLength: original.byteLength,
        mimeType: original.mimeType,
        width: original.width,
        height: original.height,
        publicUrl: url,
      };
    }
    if (
      sameIdentity(
        await this.store.head(object.tier, object.objectKey, signal),
        result,
      )
    )
      return result;
    if (
      !file ||
      !sameIdentity(
        {
          sha256: mediaChecksum(file.bytes),
          byteLength: file.bytes.length,
          mimeType: file.mimeType,
        },
        result,
      )
    )
      throw new Error('Upload bytes not available; client retry required');
    // Re-check the active lease/generation immediately before the conditional external PUT.
    const current = await this.prisma.mediaJob.findUnique({
      where: { id: job.id },
      include: jobRelations,
    });
    if (
      !current ||
      current.leaseToken !== job.leaseToken ||
      !eligible(current) ||
      current.leaseUntil! <= new Date()
    )
      throw new Error('Media job superseded');
    try {
      await this.store.put(object.tier, object.objectKey, file, result, signal);
    } catch (error) {
      if (
        !sameIdentity(
          await this.store.head(object.tier, object.objectKey, signal),
          result,
        )
      )
        throw error;
    }
    if (
      !sameIdentity(
        await this.store.head(object.tier, object.objectKey, signal),
        result,
      )
    )
      throw new Error('Stored media verification failed');
    return result;
  }
  private async pruneDeletedPublicObjects(now: Date) {
    // Retain a confirmed deletion long after all bounded writer leases have expired.
    const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    await runTradeMutation(this.prisma, async (tx) => {
      const objects = await tx.mediaObject.findMany({
        where: {
          tier: 'PUBLIC',
          state: 'DELETED',
          updatedAt: { lt: cutoff },
          jobs: { every: { state: 'DONE' } },
        },
        take: 20,
        select: { id: true },
      });
      const ids = objects.map((object) => object.id);
      if (!ids.length) return;
      await tx.mediaJob.deleteMany({ where: { objectId: { in: ids } } });
      await tx.mediaObject.deleteMany({ where: { id: { in: ids } } });
    });
  }
  private async expireStaging(now: Date) {
    await runTradeMutation(this.prisma, async (tx) => {
      const assets = await tx.mediaAsset.findMany({
        where: {
          state: 'STAGING',
          createdAt: { lt: new Date(now.getTime() - STAGING_RETENTION_MS) },
        },
        take: 8,
      });
      for (const asset of assets) await retireAsset(tx, asset);
    });
  }
}
