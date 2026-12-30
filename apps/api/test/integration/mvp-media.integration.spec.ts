import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import {
  mediaMutationSchema,
  type MediaMutationDto,
} from '@bidplace/contracts';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';
import { ImagesService } from '../../src/images/images.service';
import { TickService } from '../../src/core/tick/tick.service';
import { MediaLifecycleService } from '../../src/core/media/media-lifecycle.service';
import {
  LocalMediaObjectStore,
  MediaObjectStore,
  mediaChecksum,
} from '../../src/core/media/media-object-store';
import { PublicMediaCache } from '../../src/core/media/public-media-cache';
import { ImageProcessor } from '../../src/images/image-processor';
import { PrismaService, runTradeMutation } from '../../src/core/database';
import {
  assertReadyMedia,
  assertStoryMedia,
  schedulePublication,
  scheduleRevocation,
} from '../../src/core/media/publication';
import * as publication from '../../src/core/media/publication';
import { SellersService } from '../../src/sellers/sellers.service';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { assertUploadCapacity } from '../../src/core/media/media-upload';
import {
  mediaAssetSelect,
  toMediaAsset,
} from '../../src/core/media/media.mapper';

describe('MVP media with real PostgreSQL and local object storage', () => {
  let db: IntegrationDatabaseContext;
  let http: HttpTestApp;
  let images: ImagesService;
  let lifecycle: MediaLifecycleService;
  let prisma: PrismaService;
  let store: MediaObjectStore;
  let cache: PublicMediaCache;
  let processor: ImageProcessor;
  const file = async (color: string) => ({
    buffer: await sharp({
      create: { width: 40, height: 30, channels: 3, background: color },
    })
      .png()
      .toBuffer(),
    mimetype: 'image/png',
  });
  beforeAll(async () => {
    db = await createIntegrationDatabaseContext();
    const previous = process.env.BIDPLACE_QUERY_COUNT;
    process.env.BIDPLACE_QUERY_COUNT = '1';
    try {
      http = await createHttpTestApp(db.databaseUrl);
    } finally {
      if (previous === undefined) delete process.env.BIDPLACE_QUERY_COUNT;
      else process.env.BIDPLACE_QUERY_COUNT = previous;
    }
    // This suite drives real lifecycle ticks explicitly; no unobserved background
    // batch may claim the writer or purge jobs that we pause below.
    http.app.get(TickService).onModuleDestroy();
    images = http.app.get(ImagesService);
    lifecycle = http.app.get(MediaLifecycleService);
    prisma = http.app.get(PrismaService);
    store = http.app.get(MediaObjectStore);
    cache = http.app.get(PublicMediaCache);
    processor = http.app.get(ImageProcessor);
  }, 60_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    try {
      await http?.close();
    } finally {
      await db?.cleanup();
    }
  });

  const publicId = () => randomUUID().replace(/-/g, '').slice(0, 16);
  const actorFor = (user: { id: string; sessionVersion: number }) => ({
    sub: user.id,
    sessionVersion: user.sessionVersion,
  });
  const uploadInput = (
    workId: string,
    expectedVersion: number,
    idempotencyKey: string,
  ) => ({
    scope: { kind: 'work', workId } as const,
    kind: 'WORK_PHOTO' as const,
    expectedVersion,
    idempotencyKey,
  });
  async function testUser(role: 'USER' | 'ADMIN' = 'USER') {
    return prisma.user.create({
      data: {
        email: randomUUID() + '@example.test',
        slug: randomUUID(),
        emailVerifiedAt: new Date(),
        role,
      },
    });
  }
  async function rejectsStatus(operation: Promise<unknown>, status: number) {
    await expect(operation).rejects.toMatchObject({ status });
  }

  async function seed() {
    const user = await testUser();
    const actor = actorFor(user);
    const author = await prisma.author.create({
      data: { userId: user.id, fullName: 'Test author', country: 'BY' },
    });
    await images.upload(
      actor,
      {
        scope: { kind: 'author', authorId: author.id },
        kind: 'AVATAR',
        expectedVersion: 0,
        idempotencyKey: 'avatar',
      },
      await file('blue'),
    );
    await runTradeMutation(prisma, async (tx) => {
      await assertReadyMedia(tx, { kind: 'author', authorId: author.id });
      await tx.author.update({
        where: { id: author.id },
        data: {
          status: 'APPROVED',
          publishedAt: new Date(),
          contentVersion: { increment: 1 },
        },
      });
      await schedulePublication(tx, { kind: 'author', authorId: author.id });
    });
    const category = await prisma.category.findFirstOrThrow();
    const work = await prisma.work.create({
      data: {
        authorId: author.id,
        publicId: publicId(),
        categoryId: category.id,
        title: 'Work',
      },
    });
    return { user, actor, author, work };
  }

  async function publishWork(workId: string) {
    await runTradeMutation(prisma, async (tx) => {
      await assertReadyMedia(tx, { kind: 'work', workId });
      await tx.work.update({
        where: { id: workId },
        data: {
          status: 'APPROVED',
          publishedAt: new Date(),
          contentVersion: { increment: 1 },
        },
      });
      await schedulePublication(tx, { kind: 'work', workId });
    });
  }
  async function hideWork(workId: string) {
    await runTradeMutation(prisma, async (tx) => {
      await tx.work.update({
        where: { id: workId },
        data: { status: 'DRAFT', contentVersion: { increment: 1 } },
      });
      await scheduleRevocation(tx, { kind: 'work', workId });
    });
  }
  async function drain() {
    for (let i = 0; i < 5; i++) {
      await lifecycle.deliverPending(30);
    }
  }
  async function publicImage(id: string) {
    return toMediaAsset(
      await prisma.mediaAsset.findUnique({
        where: { id },
        select: mediaAssetSelect,
      }),
      'public',
    );
  }
  function uploaded(result: MediaMutationDto) {
    expect(result.asset).not.toBeNull();
    return result.asset!;
  }

  it('resumes exact uploads, guards owner/session, atomically replaces story references, and validates reorder', async () => {
    const { work, actor, author, user } = await seed();
    const red = await file('red');
    const input = uploadInput(work.id, 0, 'one');
    const first = await images.upload(actor, input, red);
    expect(first.contentVersion).toBe(1);
    const id = uploaded(first).id;
    const writes = vi.spyOn(store, 'put');
    expect(await images.upload(actor, input, red)).toEqual(first);
    await rejectsStatus(images.upload(actor, input, await file('green')), 409);

    const stranger = actorFor(await testUser());
    await rejectsStatus(images.upload(stranger, input, red), 404);
    for (const viewer of [undefined, stranger])
      await rejectsStatus(images.get(id, viewer, {}), 404);
    expect(await images.get(id, actor, { source: true })).toMatchObject({
      mimeType: 'image/webp',
    });
    expect(
      await prisma.mediaObject.count({
        where: { assetId: id, tier: 'PRIVATE', state: 'READY' },
      }),
    ).toBe(2);

    // A real session version change invalidates both upload replay and private media access.
    const freshActor = actorFor(
      await prisma.user.update({
        where: { id: user.id },
        data: { sessionVersion: { increment: 1 } },
      }),
    );
    await rejectsStatus(images.upload(actor, input, red), 403);
    await rejectsStatus(images.get(id, actor, { source: true }), 404);
    expect(await images.upload(freshActor, input, red)).toEqual(first);
    expect(writes).not.toHaveBeenCalled();

    const other = await prisma.work.create({
      data: { authorId: author.id, publicId: publicId() },
    });
    await rejectsStatus(
      images.upload(freshActor, uploadInput(other.id, 0, 'one'), red),
      409,
    );
    await prisma.work.update({
      where: { id: work.id },
      data: { title: 'Other tab title', contentVersion: { increment: 1 } },
    });
    await rejectsStatus(images.upload(freshActor, input, red), 409);
    expect(
      await prisma.work.findUnique({ where: { id: work.id } }),
    ).toMatchObject({ title: 'Other tab title', contentVersion: 2 });
    await rejectsStatus(
      runTradeMutation(prisma, (tx) => assertStoryMedia(tx, other.id, [id])),
      400,
    );
    await prisma.workStoryBlock.create({
      data: { workId: work.id, type: 'IMAGE', position: 0, mediaAssetId: id },
    });
    await rejectsStatus(
      images.removeWorkImage(freshActor, work.id, id, 2),
      409,
    );

    const replaced = await images.upload(
      freshActor,
      { ...uploadInput(work.id, 2, 'replace'), replaceAssetId: id },
      await file('green'),
    );
    const newId = uploaded(replaced).id;
    expect(newId).not.toBe(id);
    expect(await prisma.mediaAsset.findUnique({ where: { id } })).toMatchObject(
      { state: 'RETIRED' },
    );
    expect(
      await prisma.workStoryBlock.findFirst({ where: { workId: work.id } }),
    ).toMatchObject({ mediaAssetId: newId });
    const extraId = uploaded(
      await images.upload(
        freshActor,
        uploadInput(work.id, 3, 'extra'),
        await file('yellow'),
      ),
    ).id;
    await rejectsStatus(
      images.reorderWorkImages(freshActor, work.id, [extraId, extraId], 4),
      400,
    );
    await expect(
      images.reorderWorkImages(freshActor, work.id, [extraId, newId], 4),
    ).resolves.toEqual({ contentVersion: 5 });
    expect(
      await prisma.mediaAsset.findMany({
        where: { workId: work.id, state: 'READY' },
        orderBy: { position: 'asc' },
        select: { id: true },
      }),
    ).toEqual([{ id: extraId }, { id: newId }]);
  });

  it('recovers prepared uploads, generates derivatives once, and reopens the same files after storage restart', async () => {
    const { work, actor } = await seed();
    const original = store.put.bind(store);
    const write = vi
      .spyOn(store, 'put')
      .mockRejectedValueOnce(new Error('synthetic unavailable'));
    const green = {
      buffer: await sharp({
        create: { width: 2400, height: 1600, channels: 3, background: 'green' },
      })
        .png()
        .toBuffer(),
      mimetype: 'image/png',
    };
    const input = uploadInput(work.id, 0, 'retry');
    await rejectsStatus(images.upload(actor, input, green), 503);
    write.mockImplementation(original);
    const recovered = uploaded(await images.upload(actor, input, green));
    const id = recovered.id;
    expect(recovered).toMatchObject({ width: 2400, height: 1600 });
    const privateBytes = await images.get(id, actor, { source: true });
    expect(await sharp(privateBytes.bytes).metadata()).toMatchObject({
      width: 2400,
      height: 1600,
    });
    expect(
      await prisma.mediaAsset.count({
        where: { workId: work.id, state: 'READY' },
      }),
    ).toBe(1);

    const local = LocalMediaObjectStore.forDatabase(db.databaseUrl);
    const source = await prisma.mediaObject.findFirstOrThrow({
      where: { assetId: id, variant: 'SOURCE' },
    });
    expect(await local.head('PRIVATE', source.objectKey)).toMatchObject({
      sha256: source.sha256,
    });
    await publishWork(work.id);
    await drain();
    const dto = await publicImage(id);
    expect(dto?.fullUrl).toContain('variant=FULL&generation=');
    expect(dto).toMatchObject({ width: 640, height: 427 });
    const current = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id },
    });
    const derive = vi.spyOn(processor, 'derivative');
    write.mockClear();
    for (const variant of ['FULL', 'PREVIEW'] as const) {
      const image = await images.get(id, undefined, {
        variant,
        generation: current.generation,
      });
      expect(image.mimeType).toBe('image/webp');
    }
    await drain();
    expect(derive).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    await hideWork(work.id);
    await rejectsStatus(
      images.get(id, undefined, {
        variant: 'FULL',
        generation: current.generation,
      }),
      404,
    );
    expect(await publicImage(id)).toBeNull();
    await drain();
    await publishWork(work.id);
    await drain();
    expect((await publicImage(id))?.previewUrl).not.toEqual(dto?.previewUrl);
    expect(await local.head('PRIVATE', source.objectKey)).not.toBeNull();
  });

  it('retires an abandoned or still-writing draft upload without displacing ready media on submit', async () => {
    const { work, actor } = await seed();
    const ready = uploaded(
      await images.upload(
        actor,
        uploadInput(work.id, 0, 'ready'),
        await file('red'),
      ),
    );
    // A previous attempt lost the raw file before storing SOURCE.
    const original = store.put.bind(store);
    const put = vi
      .spyOn(store, 'put')
      .mockRejectedValueOnce(new Error('source unavailable'));
    await rejectsStatus(
      images.upload(
        actor,
        uploadInput(work.id, 1, 'lost'),
        await file('green'),
      ),
      503,
    );
    put.mockImplementation(original);
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let sourceKey: string | undefined;
    put.mockImplementation(async (tier, key, value, identity, signal) => {
      if (!sourceKey && tier === 'PRIVATE' && key.includes('/source.')) {
        sourceKey = key;
        enter();
        await released;
      }
      return original(tier, key, value, identity, signal);
    });
    const inFlight = images.upload(
      actor,
      uploadInput(work.id, 1, 'concurrent'),
      await file('blue'),
    );
    const settled = inFlight.then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    let stagingIds: string[] = [];
    try {
      await Promise.race([
        entered,
        settled.then(() => {
          throw new Error('test writer did not enter');
        }),
      ]);
      stagingIds = (
        await prisma.mediaAsset.findMany({
          where: { workId: work.id, state: 'STAGING' },
          select: { id: true },
        })
      ).map((asset) => asset.id);
      expect(stagingIds).toHaveLength(2);
      await runTradeMutation(prisma, async (tx) => {
        await assertReadyMedia(tx, { kind: 'work', workId: work.id });
        await publication.retireStagingAssets(tx, {
          kind: 'work',
          workId: work.id,
        });
        await tx.work.update({
          where: { id: work.id },
          data: { status: 'PENDING_REVIEW', contentVersion: { increment: 1 } },
        });
      });
      expect(
        await prisma.mediaAsset.count({
          where: { id: { in: stagingIds }, state: 'RETIRED' },
        }),
      ).toBe(2);
      expect(
        await prisma.mediaJob.count({
          where: { action: 'CLEANUP', object: { assetId: { in: stagingIds } } },
        }),
      ).toBe(4);
      expect(
        await prisma.work.findUnique({ where: { id: work.id } }),
      ).toMatchObject({ status: 'PENDING_REVIEW', contentVersion: 2 });
    } finally {
      release();
      await settled;
    }
    expect(await settled).toMatchObject({ error: { status: 409 } });
    await drain();
    expect(
      await prisma.mediaAsset.findMany({
        where: { workId: work.id, state: 'READY' },
        select: { id: true },
      }),
    ).toEqual([{ id: ready.id }]);
    expect(
      await prisma.mediaObject.count({
        where: { assetId: { in: stagingIds }, state: 'READY' },
      }),
    ).toBe(0);
    expect(sourceKey).toBeDefined();
    expect(await store.head('PRIVATE', sourceKey!)).toBeNull();
  });

  it('compensates a stale PUBLIC write after hide and retries purge before declaring deletion', async () => {
    const { work, actor } = await seed();
    const id = uploaded(
      await images.upload(
        actor,
        uploadInput(work.id, 0, 'stale'),
        await file('blue'),
      ),
    ).id;
    await publishWork(work.id);
    const current = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id },
    });
    // Give this fixture the first two non-revoke slots regardless of leftovers
    // or DB clock rounding. The expired publisher (0), injected cleanup (1)
    // and exact revoke (2) below must still sort ahead of its sibling (3).
    expect(
      await prisma.mediaJob.updateMany({
        where: { action: 'PUBLISH', state: 'PENDING', object: { assetId: id } },
        data: { nextAttemptAt: new Date(3) },
      }),
    ).toMatchObject({ count: 2 });
    const original = store.put.bind(store);
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let lateKey: string | undefined;
    let lateWritten = false;
    const originalHead = store.head.bind(store);
    vi.spyOn(store, 'head').mockImplementation(async (tier, key) => {
      if (lateWritten && tier === 'PUBLIC' && key === lateKey) {
        lateWritten = false;
        throw new Error('ambiguous HEAD');
      }
      return originalHead(tier, key);
    });
    vi.spyOn(store, 'put').mockImplementation(
      async (tier, key, value, identity, signal) => {
        if (!lateKey && tier === 'PUBLIC' && key.includes(id)) {
          lateKey = key;
          enter();
          await released;
          await original(tier, key, value, identity, signal);
          lateWritten = true;
          throw new Error('late ambiguous PUT');
        }
        return original(tier, key, value, identity, signal);
      },
    );
    const delivery = lifecycle.deliverPending(30);
    let staleKey: string;
    let targetUrl: string;
    const purges = vi.spyOn(cache, 'purge');
    try {
      await Promise.race([
        entered,
        delivery.then(async () => {
          if (lateKey) return;
          const jobs = await prisma.mediaJob.findMany({
            where: { action: 'PUBLISH', object: { assetId: id } },
            select: { state: true, attemptCount: true, nextAttemptAt: true },
          });
          throw new Error(`test writer did not enter: ${JSON.stringify(jobs)}`);
        }),
      ]);
      if (!lateKey) throw new Error('test writer did not enter');
      staleKey = lateKey;
      const variant = staleKey.endsWith('/full.webp') ? 'FULL' : 'PREVIEW';
      targetUrl = `/api/images/${id}?variant=${variant}&generation=${current.generation}`;
      await hideWork(work.id);
      // Explicit due order: reclaim the expired publisher in the first
      // non-revoke slot. Older private cleanup must not starve public revokes.
      expect(
        await prisma.mediaJob.updateMany({
          where: {
            action: 'PUBLISH',
            state: 'RUNNING',
            object: { objectKey: staleKey },
          },
          data: { leaseUntil: new Date(0), nextAttemptAt: new Date(0) },
        }),
      ).toMatchObject({ count: 1 });
      expect(
        await prisma.mediaJob.updateMany({
          where: { action: 'REVOKE', object: { objectKey: staleKey } },
          data: { nextAttemptAt: new Date(2) },
        }),
      ).toMatchObject({ count: 1 });
      const asset = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id },
      });
      for (let i = 0; i < 14; i++) {
        const retired = await prisma.mediaAsset.create({
          data: {
            authorId: asset.authorId,
            workId: asset.workId,
            kind: 'STORY_PHOTO',
            state: 'RETIRED',
          },
        });
        await prisma.mediaObject.create({
          data: {
            assetId: retired.id,
            variant: 'PREVIEW',
            tier: 'PRIVATE',
            pipelineVersion: 'p2',
            objectKey: `assets/${retired.id}/p2/preview.webp`,
            state: 'DELETE_PENDING',
            mimeType: 'image/webp',
            byteLength: 1,
            width: 1,
            height: 1,
            sha256: 'a'.repeat(64),
            jobs: {
              create: {
                action: 'CLEANUP',
                generation: 0,
                dedupeKey: 'backlog:' + retired.id,
                nextAttemptAt: new Date(1),
              },
            },
          },
        });
      }
      await lifecycle.deliverPending(2);
      expect(
        purges.mock.calls.some(([urls]) => urls.includes(targetUrl)),
      ).toBe(true);
      // A cleanup backlog cannot starve this work's revoke. Reclamation
      // deliberately re-arms a revoke even if the first tick already deleted it.
      expect(
        await prisma.mediaJob.findFirst({
          where: { action: 'PUBLISH', object: { objectKey: staleKey } },
        }),
      ).toMatchObject({ state: 'DONE' });
      expect(
        await prisma.mediaObject.findFirst({ where: { objectKey: staleKey } }),
      ).toMatchObject({ state: 'DELETE_PENDING' });
      expect(
        await prisma.mediaJob.updateMany({
          where: {
            action: 'REVOKE',
            state: 'PENDING',
            object: { objectKey: staleKey },
          },
          data: { nextAttemptAt: new Date(0) },
        }),
      ).toMatchObject({ count: 1 });
      await lifecycle.deliverPending(30);
      expect(
        await prisma.mediaObject.findFirst({ where: { objectKey: staleKey } }),
      ).toMatchObject({ state: 'DELETED' });
      expect(await store.head('PUBLIC', staleKey)).toBeNull();
    } finally {
      release();
      await delivery;
    }
    expect(
      await prisma.mediaObject.findFirst({ where: { objectKey: staleKey } }),
    ).toMatchObject({ state: 'DELETE_PENDING' });
    let failTarget = true;
    const purge = purges.mockImplementation(async (urls) => {
      if (failTarget && urls.includes(targetUrl)) {
        failTarget = false;
        throw new Error('synthetic cache failure');
      }
    });
    await lifecycle.deliverPending(30);
    expect(
      await prisma.mediaJob.count({
        where: {
          action: 'REVOKE',
          state: 'FAILED',
          object: { objectKey: staleKey },
        },
      }),
    ).toBeGreaterThan(0);
    expect(failTarget).toBe(false);
    expect(
      await prisma.mediaObject.findFirst({ where: { objectKey: staleKey } }),
    ).toMatchObject({ state: 'DELETE_PENDING' });
    await expect(
      images.get(id, undefined, {
        variant: 'PREVIEW',
        generation: current.generation,
      }),
    ).rejects.toMatchObject({ status: 404 });
    await prisma.mediaJob.updateMany({
      where: {
        action: 'REVOKE',
        state: 'FAILED',
        object: { objectKey: staleKey },
      },
      data: { nextAttemptAt: new Date(0) },
    });
    await drain();
    const tombstone = await prisma.mediaObject.findFirstOrThrow({
      where: { objectKey: staleKey },
    });
    expect(tombstone.state).toBe('DELETED');
    expect(
      await prisma.mediaJob.findFirst({
        where: { objectId: tombstone.id, action: 'REVOKE' },
      }),
    ).toMatchObject({ state: 'PENDING' });
    const lateBytes = Buffer.from('synthetic late bytes');
    await original(
      'PUBLIC',
      tombstone.objectKey,
      { bytes: lateBytes, mimeType: 'image/webp' },
      {
        sha256: mediaChecksum(lateBytes),
        byteLength: lateBytes.length,
        mimeType: 'image/webp',
      },
    );
    await prisma.mediaJob.updateMany({
      where: { action: 'REVOKE', state: 'PENDING', object: { assetId: id } },
      data: { nextAttemptAt: new Date(0) },
    });
    await drain();
    expect(purge).toHaveBeenCalled();
    const objects = await prisma.mediaObject.findMany({
      where: { assetId: id, tier: 'PUBLIC' },
    });
    expect(objects.every((o) => o.state === 'DELETED')).toBe(true);
    for (const object of objects)
      expect(await store.head('PUBLIC', object.objectKey)).toBeNull();
  }, 60_000);
  it('accepts cache-busting media retries without changing bytes, selection, or visibility', async () => {
    const { work, actor } = await seed();
    const id = uploaded(
      await images.upload(
        actor,
        uploadInput(work.id, 0, 'media-transport'),
        await file('red'),
      ),
    ).id;
    const guest = new HttpTestClient(http.baseUrl);
    const imagePath = `/images/${id}`;
    expect((await guest.get(imagePath)).status).toBe(404);
    expect((await guest.get(imagePath + '?media_retry=1')).status).toBe(404);
    expect(
      (await guest.get(imagePath + '?source=true&media_retry=4')).status,
    ).toBe(404);

    await publishWork(work.id);
    await drain();
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id } });
    const publicPath = `${imagePath}?variant=PREVIEW&generation=${asset.generation}`;
    const original = await guest.get(publicPath);
    expect(original.status).toBe(200);
    expect(original.headers.get('Content-Type')).toBe('image/webp');
    expect(original.headers.get('Cache-Control')).toBe('private, no-store');
    const originalBytes = Buffer.from(await original.arrayBuffer());
    expect(originalBytes.length).toBeGreaterThan(0);
    for (const retry of ['1', '2', '3', '4', '2147483647']) {
      const retried = await guest.get(publicPath + `&media_retry=${retry}`);
      expect(retried.status).toBe(200);
      expect(retried.headers.get('Content-Type')).toBe('image/webp');
      expect(retried.headers.get('Cache-Control')).toBe('private, no-store');
      expect(Buffer.from(await retried.arrayBuffer())).toEqual(originalBytes);
    }
    for (const query of [
      'media_retry=0',
      'media_retry=-1',
      'media_retry=1.5',
      'media_retry=2147483648',
      'media_retry=1&media_retry=2',
      'media_retry=1&arbitrary=1',
      'arbitrary=1',
      'media_retry=1&source=true',
    ]) {
      expect((await guest.get(publicPath + '&' + query)).status).toBe(400);
    }
    expect(
      (await guest.get(imagePath + '?source=true&media_retry=1')).status,
    ).toBe(404);
    await hideWork(work.id);
    expect((await guest.get(publicPath + '&media_retry=1')).status).toBe(404);
    await drain();
    expect((await guest.get(publicPath)).status).toBe(404);
    expect((await guest.get(publicPath + '&media_retry=4')).status).toBe(404);
  });

  it('uses the real upload route, rejects malformed or anonymous input, and retains only exact receipt preview access', async () => {
    const { work, actor, user, author } = await seed();
    const password = 'MediaSyntheticPassword42';
    const passwordHash = await http.app
      .get(PasswordHasherService)
      .hash(password);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    const owner = new HttpTestClient(http.baseUrl);
    const guest = new HttpTestClient(http.baseUrl);
    expect(
      (
        await owner.post('/auth/login', {
          email: user.email,
          password,
          turnstileToken: 'synthetic',
        })
      ).status,
    ).toBe(201);
    const path = '/author/works/' + work.id + '/images';
    const postImage = (client: HttpTestClient, blob: Blob, key: string) => {
      const body = new FormData();
      body.append('image', blob, 'photo.png');
      body.append('expectedVersion', '0');
      body.append('kind', 'WORK_PHOTO');
      return client.request(path, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body,
      });
    };
    const red = await file('red');
    const png = new Blob([new Uint8Array(red.buffer)], { type: 'image/png' });
    expect((await postImage(guest, png, 'unknown')).status).toBe(401);
    expect(
      (
        await postImage(
          owner,
          new Blob([new Uint8Array(red.buffer)], { type: 'image/jpeg' }),
          'bad-mime',
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await postImage(
          owner,
          new Blob([Buffer.from('bad')], { type: 'image/png' }),
          'bad-payload',
        )
      ).status,
    ).toBe(400);
    const response = await postImage(owner, png, 'cover');
    expect(response.status).toBe(201);
    const cover = uploaded(mediaMutationSchema.parse(await response.json())).id;
    const preview = await owner.get('/images/' + cover);
    expect(preview.status).toBe(200);
    expect(preview.headers.get('Cache-Control')).toBe('private, no-store');
    expect((await guest.get('/images/' + cover)).status).toBe(404);

    const other = uploaded(
      await images.upload(
        actor,
        uploadInput(work.id, 1, 'other'),
        await file('green'),
      ),
    ).id;
    const buyer = await testUser();
    const stranger = await testUser();
    const admin = await testUser('ADMIN');
    // A ready owner/admin read and a forbidden source request never consult
    // purchase history. The spy forwards to real PostgreSQL and records calls
    // synchronously, unlike Prisma's asynchronous query log delivery.
    const orderLookups = vi.spyOn(prisma.order, 'findFirst');
    for (const privileged of [actor, actorFor(admin)])
      expect((await images.get(cover, privileged, {})).mimeType).toBe(
        'image/webp',
      );
    await rejectsStatus(
      images.get(cover, actorFor(stranger), { source: true }),
      404,
    );
    expect(orderLookups).not.toHaveBeenCalled();
    const now = new Date();
    const listing = await prisma.listing.create({
      data: {
        workId: work.id,
        type: 'FIXED',
        status: 'ENDED',
        priceMinor: 100,
        currency: 'BYN',
        startsAt: new Date(now.getTime() - 2000),
        endedAt: now,
      },
    });
    await prisma.order.create({
      data: {
        publicId: publicId(),
        dealCode: '123456',
        listingId: listing.id,
        workId: work.id,
        sellerUserId: user.id,
        buyerUserId: buyer.id,
        source: 'FIXED_PURCHASE',
        currency: 'BYN',
        amountMinor: 100,
        status: 'COMPLETED',
        activatedAt: new Date(now.getTime() - 1000),
        contactDeadlineAt: new Date(now.getTime() + 60000),
        completedAt: now,
        idempotencyKey: 'completed-sale',
        workTitleSnapshot: 'Work',
        workPublicIdSnapshot: work.publicId,
        sellerNameSnapshot: 'Test author',
        coverAssetIdSnapshot: cover,
      },
    });
    await images.removeWorkImage(actor, work.id, cover, 2);
    await drain();
    let buyerActor = actorFor(buyer);
    orderLookups.mockClear();
    for (const viewer of [buyerActor, actorFor(admin)])
      expect((await images.get(cover, viewer, {})).mimeType).toBe('image/webp');
    // Each successful read checks again after storage I/O.
    expect(orderLookups).toHaveBeenCalledTimes(4);
    // Prove the second permission check in behavior, not just query counts:
    // revoke the session after the real private preview has been read.
    const originalGet = store.get.bind(store);
    const revokingRead = vi.spyOn(store, 'get').mockImplementationOnce(
      async (tier, key, signal) => {
        const file = await originalGet(tier, key, signal);
        buyerActor = actorFor(
          await prisma.user.update({
            where: { id: buyer.id },
            data: { sessionVersion: { increment: 1 } },
          }),
        );
        return file;
      },
    );
    try {
      await rejectsStatus(images.get(cover, buyerActor, {}), 404);
      expect(revokingRead).toHaveBeenCalledTimes(1);
    } finally {
      revokingRead.mockRestore();
    }
    await rejectsStatus(images.get(other, buyerActor, {}), 404);
    await rejectsStatus(images.get(cover, buyerActor, { source: true }), 404);
    await rejectsStatus(images.get(cover, actorFor(stranger), {}), 404);
    expect(
      await prisma.mediaObject.findFirst({
        where: { assetId: cover, variant: 'PREVIEW', tier: 'PRIVATE' },
      }),
    ).toMatchObject({ state: 'READY' });

    const input = uploadInput(work.id, 3, 'quota');
    for (const quota of [
      { authorBytes: 1, totalBytes: 2 ** 30 },
      { authorBytes: 2 ** 30, totalBytes: 1 },
    ]) {
      await rejectsStatus(
        runTradeMutation(prisma, (tx) =>
          assertUploadCapacity(tx, input, author.id, 10, quota),
        ),
        413,
      );
    }

    // Completed private cleanup may prune old PREVIEW metadata, but never a
    // retained receipt or the SOURCE replay identity.
    await images.removeWorkImage(actor, work.id, other, 3);
    await drain();
    await prisma.mediaJob.updateMany({
      where: {
        action: 'CLEANUP',
        state: 'PENDING',
        object: { assetId: other },
      },
      data: { nextAttemptAt: new Date(0) },
    });
    await drain();
    expect(
      await prisma.mediaJob.count({
        where: {
          action: 'CLEANUP',
          state: { not: 'DONE' },
          object: { assetId: other },
        },
      }),
    ).toBe(0);
    await prisma.mediaObject.updateMany({
      where: { assetId: other, state: 'DELETED' },
      data: { updatedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });
    await lifecycle.deliverPending(1);
    expect(
      await prisma.mediaObject.findFirst({
        where: { assetId: other, variant: 'PREVIEW', tier: 'PRIVATE' },
      }),
    ).toBeNull();
    expect(
      await prisma.mediaObject.findFirst({
        where: { assetId: other, variant: 'SOURCE', tier: 'PRIVATE' },
      }),
    ).toMatchObject({ state: 'DELETED' });
    await rejectsStatus(
      images.upload(
        actor,
        uploadInput(work.id, 1, 'other'),
        await file('green'),
      ),
      409,
    );
    expect((await images.get(cover, buyerActor, {})).mimeType).toBe(
      'image/webp',
    );
  });

  it('invalidates and re-approves a 150-work author with bounded SQL, drains the revoke backlog and exposes overdue jobs', async () => {
    const { user, author, work } = await seed();
    const admin = await testUser('ADMIN');
    const sellers = http.app.get(SellersService);
    await drain();
    const now = new Date();
    const works = Array.from({ length: 150 }, () => ({
      id: randomUUID(),
      publicId: publicId(),
      authorId: author.id,
      categoryId: work.categoryId,
      title: 'Published work',
      status: 'APPROVED' as const,
      publishedAt: now,
    }));
    await prisma.work.createMany({ data: works });
    const assets = works.map((work) => ({
      id: randomUUID(),
      authorId: author.id,
      workId: work.id,
      kind: 'WORK_PHOTO' as const,
      position: 0,
      state: 'READY' as const,
      generation: 1,
    }));
    await prisma.mediaAsset.createMany({ data: assets });
    const bytes = await sharp({
      create: { width: 16, height: 16, channels: 3, background: 'orange' },
    })
      .webp()
      .toBuffer();
    const identity = {
      sha256: mediaChecksum(bytes),
      byteLength: bytes.length,
      mimeType: 'image/webp',
    };
    const objects = assets.flatMap((asset) =>
      [
        {
          tier: 'PRIVATE' as const,
          variant: 'SOURCE' as const,
          publicationGeneration: 0,
          objectKey: `assets/${asset.id}/source.webp`,
          publicUrl: null,
        },
        {
          tier: 'PRIVATE' as const,
          variant: 'PREVIEW' as const,
          publicationGeneration: 0,
          objectKey: `assets/${asset.id}/p2/preview.webp`,
          publicUrl: null,
        },
        ...(['PREVIEW', 'FULL'] as const).map((variant) => ({
          tier: 'PUBLIC' as const,
          variant,
          publicationGeneration: 1,
          objectKey: `assets/${asset.id}/g1/p2/${variant.toLowerCase()}.webp`,
          publicUrl: `/api/images/${asset.id}?variant=${variant}&generation=1`,
        })),
      ].map((object) => ({
        ...object,
        id: randomUUID(),
        assetId: asset.id,
        state: 'READY' as const,
        pipelineVersion: 'p2',
        width: 16,
        height: 16,
        ...identity,
      })),
    );
    await prisma.mediaObject.createMany({ data: objects });
    const publicObjects = objects.filter((object) => object.tier === 'PUBLIC');
    await prisma.mediaJob.createMany({
      data: publicObjects.map((object) => ({
        objectId: object.id,
        action: 'PUBLISH',
        generation: 1,
        dedupeKey: `publish:${object.assetId}:1:${object.variant}`,
        state: 'DONE',
        attemptCount: 1,
      })),
    });
    for (let i = 0; i < objects.length; i += 16) {
      await Promise.all(
        objects
          .slice(i, i + 16)
          .map((object) =>
            store.put(
              object.tier,
              object.objectKey,
              { bytes, mimeType: identity.mimeType },
              identity,
            ),
          ),
      );
    }
    const running = publicObjects[0]!;
    const leaseToken = randomUUID();
    await prisma.mediaObject.update({
      where: { id: running.id },
      data: { state: 'DELETE_PENDING' },
    });
    await prisma.mediaJob.create({
      data: {
        objectId: running.id,
        action: 'REVOKE',
        generation: 1,
        dedupeKey: 'REVOKE:' + running.id,
        state: 'RUNNING',
        leaseToken,
        leaseUntil: new Date(Date.now() + 60_000),
      },
    });
    const beforeQuota = PrismaService.queryCount;
    const position = await runTradeMutation(prisma, (tx) =>
      assertUploadCapacity(
        tx,
        uploadInput(work.id, 0, 'quota-scale'),
        author.id,
        bytes.length,
        { authorBytes: 256 * 1024 * 1024, totalBytes: 2 * 1024 * 1024 * 1024 },
      ),
    );
    const quotaQueries = PrismaService.queryCount - beforeQuota;
    expect(position).toBe(0);
    expect(quotaQueries).toBeLessThan(12);

    const beforeBan = PrismaService.queryCount;
    await runTradeMutation(prisma, async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { status: 'BANNED', sessionVersion: { increment: 1 } },
      });
      await sellers.suspendForAccountBan(
        tx,
        user.id,
        admin.id,
        'synthetic bulk suspension',
      );
    });
    const banQueries = PrismaService.queryCount - beforeBan;
    expect(banQueries).toBeGreaterThan(0);
    expect(banQueries).toBeLessThan(80);
    expect(
      await prisma.user.findUnique({ where: { id: user.id } }),
    ).toMatchObject({ status: 'BANNED' });
    expect(
      await prisma.author.findUnique({ where: { id: author.id } }),
    ).toMatchObject({ status: 'SUSPENDED' });
    const target = { asset: { authorId: author.id }, tier: 'PUBLIC' as const };
    expect(
      await prisma.mediaObject.count({ where: { ...target, state: 'READY' } }),
    ).toBe(0);
    expect(
      await prisma.mediaJob.findFirst({
        where: { objectId: running.id, action: 'REVOKE' },
      }),
    ).toMatchObject({ state: 'RUNNING', leaseToken });
    await prisma.mediaJob.updateMany({
      where: { objectId: running.id, action: 'REVOKE' },
      data: { state: 'PENDING', leaseToken: null, leaseUntil: null },
    });
    await prisma.mediaJob.updateMany({
      where: { action: 'REVOKE', object: target },
      data: {
        createdAt: new Date(Date.now() - 6 * 60_000),
        nextAttemptAt: new Date(0),
      },
    });
    const health = await lifecycle.getRevocationHealth();
    expect(health.overdue).toBeGreaterThanOrEqual(publicObjects.length);
    expect(health.oldestAgeMs).toBeGreaterThanOrEqual(6 * 60_000 - 1000);
    const processed = await lifecycle.drainPending(Date.now() + 20_000);
    const deleted = await prisma.mediaObject.findMany({
      where: { ...target, state: 'DELETED' },
      select: { objectKey: true },
    });
    expect(processed).toBeGreaterThan(100);
    expect(deleted.length).toBeGreaterThan(100);
    for (const object of deleted.slice(0, 3))
      expect(await store.head('PUBLIC', object.objectKey)).toBeNull();
    expect((await lifecycle.getRevocationHealth()).overdue).toBeLessThan(
      health.overdue,
    );

    const beforeRestore = PrismaService.queryCount;
    await runTradeMutation(prisma, async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { status: 'ACTIVE' },
      });
      await tx.author.update({
        where: { id: author.id },
        data: { status: 'APPROVED' },
      });
      await schedulePublication(tx, { kind: 'author', authorId: author.id });
    });
    const restoreQueries = PrismaService.queryCount - beforeRestore;
    expect(restoreQueries).toBeLessThan(80);
    const planned = await prisma.mediaObject.count({
      where: { ...target, state: 'PLANNED', publicationGeneration: 3 },
    });
    expect(planned).toBeGreaterThanOrEqual(publicObjects.length);
    await runTradeMutation(prisma, (tx) =>
      schedulePublication(tx, { kind: 'author', authorId: author.id }),
    );
    expect(
      await prisma.mediaObject.count({
        where: { ...target, state: 'PLANNED', publicationGeneration: 3 },
      }),
    ).toBe(planned);
  }, 60_000);
});
