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
    http = await createHttpTestApp(db.databaseUrl);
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
    const green = await file('green');
    const input = uploadInput(work.id, 0, 'retry');
    await rejectsStatus(images.upload(actor, input, green), 503);
    write.mockImplementation(original);
    const id = uploaded(await images.upload(actor, input, green)).id;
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
    const purges = vi.spyOn(cache, 'purge');
    try {
      await Promise.race([
        entered,
        delivery.then(() => {
          throw new Error('test writer did not enter');
        }),
      ]);
      if (!lateKey) throw new Error('test writer did not enter');
      staleKey = lateKey;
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
      await prisma.mediaJob.updateMany({
        where: { action: 'REVOKE', object: { assetId: id } },
        data: { nextAttemptAt: new Date(2) },
      });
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
        purges.mock.calls.some(([urls]) =>
          urls.some((url) => url.includes(id)),
        ),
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
    const targetVariant = staleKey.endsWith('/full.webp') ? 'FULL' : 'PREVIEW';
    let failTarget = true;
    const purge = purges.mockImplementation(async (urls) => {
      if (
        failTarget &&
        urls.some(
          (url) => url.includes(id) && url.includes('variant=' + targetVariant),
        )
      ) {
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
    const buyerActor = actorFor(buyer);
    for (const viewer of [buyerActor, actorFor(admin)])
      expect((await images.get(cover, viewer, {})).mimeType).toBe('image/webp');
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
  });
});
