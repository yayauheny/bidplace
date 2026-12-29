import {
  Inject,
  Injectable,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { AuthPrincipal, MediaMutationDto } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { SERVER_ENV, type ServerEnv } from '../core/config';
import { PrismaService, runTradeMutation } from '../core/database';
import { MediaLifecycleService } from '../core/media/media-lifecycle.service';
import {
  MediaObjectStore,
  mediaInputChecksum,
} from '../core/media/media-object-store';
import {
  assertUploadCapacity,
  assertUploadWritable,
  findUpload,
  reserveUpload,
  uploadResult,
  type UploadInput,
} from '../core/media/media-upload';
import { retireAsset } from '../core/media/publication';
import { ImageProcessor } from './image-processor';
import type { RawImageUpload } from './image-upload-policy';
import {
  requireEditableWork,
  bumpWorkVersion,
  notFound,
  stateConflict,
} from '../products/product-write-guard';

type Actor = Pick<AuthPrincipal, 'sub' | 'sessionVersion'>;
type ReadOptions = {
  source?: boolean | undefined;
  variant?: 'PREVIEW' | 'FULL' | undefined;
  generation?: number | undefined;
};

@Injectable()
export class ImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: MediaLifecycleService,
    private readonly processor: ImageProcessor,
    private readonly store: MediaObjectStore,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
  ) {}

  async upload(
    actor: Actor,
    input: UploadInput,
    file: RawImageUpload,
  ): Promise<MediaMutationDto> {
    if (!file?.buffer?.length)
      throw new BadRequestException('Image file is required');
    const checksum = mediaInputChecksum(file);
    const quota = {
      authorBytes: this.env.MEDIA_AUTHOR_SOURCE_BYTES_LIMIT,
      totalBytes: this.env.MEDIA_TOTAL_SOURCE_BYTES_LIMIT,
    };
    const replay = await runTradeMutation(this.prisma, async (tx) => {
      const existing = await findUpload(tx, actor, input, checksum);
      if (existing?.state === 'STAGING')
        await assertUploadWritable(tx, actor, input);
      if (!existing) {
        const authorId = await assertUploadWritable(tx, actor, input);
        await assertUploadCapacity(tx, input, authorId, 0, quota);
      }
      return existing;
    });
    if (replay?.state === 'READY')
      return runTradeMutation(this.prisma, (tx) =>
        uploadResult(tx, actor, input, replay.id),
      );
    const media = await this.processor.process(file, input.kind);
    const asset = await runTradeMutation(this.prisma, (tx) =>
      reserveUpload(tx, actor, input, checksum, media, quota),
    );
    if (asset.state !== 'READY') {
      try {
        await this.lifecycle.prepareAsset(asset.id, media);
      } catch (error) {
        if (!(error instanceof ServiceUnavailableException)) throw error;
        // A paused writer may have been retired by submit or already completed
        // by another identical request. Recheck the same owned replay identity;
        // only a genuinely writable unfinished reservation remains retryable.
        const completed = await runTradeMutation(this.prisma, async (tx) => {
          const latest = await findUpload(tx, actor, input, checksum);
          if (latest?.state === 'READY')
            return uploadResult(tx, actor, input, latest.id);
          if (latest?.state === 'STAGING')
            await assertUploadWritable(tx, actor, input);
          return null;
        });
        if (completed) return completed;
        throw error;
      }
    }
    return runTradeMutation(this.prisma, (tx) =>
      uploadResult(tx, actor, input, asset.id),
    );
  }
  async removeWorkImage(
    actor: Actor,
    workId: string,
    assetId: string,
    expectedVersion: number,
  ): Promise<MediaMutationDto> {
    return runTradeMutation(this.prisma, async (tx) => {
      await requireEditableWork(
        tx,
        actor.sub,
        workId,
        expectedVersion,
        actor.sessionVersion,
      );
      const asset = await tx.mediaAsset.findFirst({
        where: { id: assetId, workId, state: 'READY' },
      });
      if (!asset) notFound();
      if (
        await tx.workStoryBlock.count({
          where: { workId, mediaAssetId: assetId },
        })
      )
        stateConflict();
      await retireAsset(tx, asset);
      if (asset.kind === 'WORK_PHOTO') {
        const ids = (
          await tx.mediaAsset.findMany({
            where: { workId, kind: 'WORK_PHOTO', state: 'READY' },
            orderBy: { position: 'asc' },
            select: { id: true },
          })
        ).map((a) => a.id);
        await this.setOrder(tx, workId, ids);
      }
      const updated = await bumpWorkVersion(tx, workId, expectedVersion);
      return { contentVersion: updated.contentVersion, asset: null };
    });
  }
  async reorderWorkImages(
    actor: Actor,
    workId: string,
    ids: string[],
    expectedVersion: number,
  ) {
    return runTradeMutation(this.prisma, async (tx) => {
      await requireEditableWork(
        tx,
        actor.sub,
        workId,
        expectedVersion,
        actor.sessionVersion,
      );
      const gallery = await tx.mediaAsset.findMany({
        where: { workId, kind: 'WORK_PHOTO', state: 'READY' },
        select: { id: true },
      });
      if (
        ids.length !== gallery.length ||
        new Set(ids).size !== ids.length ||
        gallery.some((asset) => !ids.includes(asset.id))
      )
        throw new BadRequestException(
          'Provide every gallery image exactly once',
        );
      await this.setOrder(tx, workId, ids);
      return {
        contentVersion: (await bumpWorkVersion(tx, workId, expectedVersion))
          .contentVersion,
      };
    });
  }
  private async setOrder(
    tx: Prisma.TransactionClient,
    workId: string,
    ids: string[],
  ) {
    const where = {
      workId,
      kind: 'WORK_PHOTO' as const,
      state: 'READY' as const,
    };
    const maximum = await tx.mediaAsset.aggregate({
      where,
      _max: { position: true },
    });
    // A partial unique index applies to READY gallery positions. Move them out of the way first.
    await tx.mediaAsset.updateMany({
      where,
      data: {
        position: { increment: (maximum._max.position ?? 0) + ids.length + 1 },
      },
    });
    for (const [position, id] of ids.entries())
      await tx.mediaAsset.update({ where: { id }, data: { position } });
  }
  async get(id: string, actor: Actor | undefined, options: ReadOptions) {
    const object = await this.authorizeRead(id, actor, options);
    const file = await this.store.get(object.tier, object.objectKey);
    if (!file) notFound();
    // A hide, ban or session revocation may have committed while reading storage.
    if ((await this.authorizeRead(id, actor, options)).id !== object.id)
      notFound();
    return file;
  }
  private async authorizeRead(
    id: string,
    actor: Actor | undefined,
    options: ReadOptions,
  ) {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id },
      include: {
        author: { include: { user: { select: { status: true } } } },
        work: true,
        objects: { where: { state: 'READY' } },
        storyBlocks: { select: { id: true } },
      },
    });
    if (!asset) notFound();
    const publicRequest = options.generation !== undefined;
    if (publicRequest) {
      if (
        this.env.MEDIA_STORAGE_PROVIDER !== 'local' ||
        options.source ||
        !options.variant ||
        asset.state !== 'READY' ||
        asset.generation !== options.generation ||
        asset.author.status !== 'APPROVED' ||
        asset.author.user.status !== 'ACTIVE' ||
        (asset.kind !== 'AVATAR' &&
          (asset.work?.status !== 'APPROVED' ||
            asset.work.deletedAt ||
            (asset.kind === 'STORY_PHOTO' && !asset.storyBlocks.length)))
      )
        notFound();
      const objects = asset.objects.filter(
        (o) =>
          o.tier === 'PUBLIC' && o.publicationGeneration === asset.generation,
      );
      if (
        !objects.some((o) => o.variant === 'PREVIEW') ||
        (asset.kind !== 'AVATAR' && !objects.some((o) => o.variant === 'FULL'))
      )
        notFound();
      const selected = objects.find((o) => o.variant === options.variant);
      if (!selected) notFound();
      return selected;
    }
    const viewer =
      actor &&
      (await this.prisma.user.findFirst({
        where: {
          id: actor.sub,
          status: 'ACTIVE',
          sessionVersion: actor.sessionVersion,
        },
        select: { id: true, role: true },
      }));
    if (!viewer) notFound();
    const privileged =
      viewer.id === asset.author.userId || viewer.role === 'ADMIN';
    if (!privileged || asset.state !== 'READY') {
      // A receipt grants only its exact retained preview, never a source.
      if (options.source) notFound();
      const retained = await this.prisma.order.findFirst({
        where: {
          coverAssetIdSnapshot: id,
          ...(viewer.role === 'ADMIN'
            ? {}
            : {
                OR: [{ sellerUserId: viewer.id }, { buyerUserId: viewer.id }],
              }),
        },
        select: { id: true },
      });
      if (!retained) notFound();
    }
    const selected = asset.objects.find(
      (o) =>
        o.tier === 'PRIVATE' &&
        o.variant === (options.source ? 'SOURCE' : 'PREVIEW'),
    );
    if (!selected) notFound();
    return selected;
  }
}
