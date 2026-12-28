import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  portfolioWorkDetailResponseSchema,
  portfolioHomeResponseSchema,
  portfolioWorksResponseSchema,
  sellerProfileResponseSchema,
  productResponseSchema,
} from '@bidplace/contracts';
import type { PrismaService } from '../../src/core/database';
import { PublicIdService } from '../../src/core/public-id';
import { SellersService } from '../../src/sellers/sellers.service';
import { ProductsService } from '../../src/products/products.service';
import { PortfolioService } from '../../src/portfolio/portfolio.service';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

let database: IntegrationDatabaseContext;
let prisma: PrismaService;
let sellers: SellersService;
let products: ProductsService;
let portfolio: PortfolioService;
beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  prisma = database.prisma as PrismaService;
  sellers = new SellersService(prisma);
  products = new ProductsService(prisma, new PublicIdService());
  portfolio = new PortfolioService(prisma);
});
afterAll(async () => {
  await database?.cleanup();
});
async function actor(role: 'USER' | 'ADMIN' = 'USER') {
  const label = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      email: `${label}@catalog.test`,
      slug: `u-${label}`,
      emailVerifiedAt: new Date(),
      role,
    },
  });
  return { id: user.id, sessionVersion: user.sessionVersion };
}
// Synthetic storage metadata, only for DB state/projection integration. Actual object I/O is tested by the media owner.
async function readyPhoto(
  authorId: string,
  kind: 'AVATAR' | 'WORK_PHOTO' | 'STORY_PHOTO',
  workId?: string,
) {
  const asset = await prisma.mediaAsset.create({
    data: {
      authorId,
      kind,
      workId: workId ?? null,
      state: 'READY',
      position: kind === 'WORK_PHOTO' ? 0 : null,
    },
  });
  for (const variant of ['SOURCE', 'PREVIEW'] as const)
    await prisma.mediaObject.create({
      data: {
        assetId: asset.id,
        variant,
        tier: 'PRIVATE',
        pipelineVersion: 'p2',
        objectKey: `fixture/${asset.id}/${variant}`,
        mimeType: 'image/webp',
        byteLength: 100,
        sha256: 'a'.repeat(64),
        width: 100,
        height: 100,
        state: 'READY',
      },
    });
  return asset;
}
// The first storage write was interrupted after a durable reservation. No raw bytes survive the client's reload.
async function abandonedPhoto(
  user: Awaited<ReturnType<typeof actor>>,
  authorId: string,
  version: number,
  workId?: string,
) {
  const asset = await prisma.mediaAsset.create({
    data: {
      authorId,
      workId: workId ?? null,
      kind: workId ? 'WORK_PHOTO' : 'AVATAR',
      position: workId ? 1 : null,
      state: 'STAGING',
    },
  });
  for (const variant of ['SOURCE', 'PREVIEW'] as const) {
    const source = variant === 'SOURCE';
    await prisma.mediaObject.create({
      data: {
        assetId: asset.id,
        variant,
        tier: 'PRIVATE',
        pipelineVersion: 'p2',
        objectKey: `abandoned/${asset.id}/${variant}`,
        mimeType: 'image/webp',
        byteLength: 100,
        sha256: 'a'.repeat(64),
        width: 100,
        height: 100,
        state: 'PLANNED',
        jobs: {
          create: {
            action: 'PREPARE',
            generation: 0,
            dedupeKey: source
              ? `upload:${createHash('sha256').update(randomUUID()).digest('hex')}:${version}:${user.sessionVersion}:-`
              : `preview:${asset.id}`,
            inputChecksum: source ? 'b'.repeat(64) : null,
            state: source ? 'RUNNING' : 'PENDING',
            ...(source
              ? {
                  leaseToken: randomUUID(),
                  leaseUntil: new Date(Date.now() + 120_000),
                  attemptCount: 1,
                }
              : {}),
          },
        },
      },
    });
  }
  return asset;
}
async function expectDiscarded(assetId: string) {
  expect(
    await prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } }),
  ).toMatchObject({ state: 'RETIRED', generation: 1 });
  const objects = await prisma.mediaObject.findMany({
    where: { assetId },
    include: { jobs: true },
  });
  expect(objects).toHaveLength(2);
  for (const object of objects) {
    expect(object).toMatchObject({ tier: 'PRIVATE', state: 'DELETE_PENDING' });
    expect(object.jobs.filter((job) => job.action === 'CLEANUP')).toHaveLength(
      1,
    );
    if (object.variant === 'SOURCE')
      expect(object.jobs.find((job) => job.action === 'PREPARE')).toMatchObject(
        { state: 'RUNNING', leaseToken: expect.any(String) },
      );
  }
}
async function finishPublic(assetId: string, variant?: 'PREVIEW' | 'FULL') {
  const objects = await prisma.mediaObject.findMany({
    where: {
      assetId,
      tier: 'PUBLIC',
      state: 'PLANNED',
      ...(variant ? { variant } : {}),
    },
  });
  for (const object of objects) {
    await prisma.mediaObject.update({
      where: { id: object.id },
      data: {
        state: 'READY',
        publicUrl: `https://images.example.test/${object.objectKey}`,
      },
    });
    await prisma.mediaJob.updateMany({
      where: { objectId: object.id, action: 'PUBLISH' },
      data: { state: 'DONE' },
    });
  }
}
async function approvedAuthor() {
  const user = await actor();
  const admin = await actor('ADMIN');
  const { sellerProfile: initial } = await sellers.create(user, {
    fullName: 'Makers ' + user.id,
    country: 'BY',
    biography: 'Maker bio',
    discipline: 'Ceramics',
  });
  const avatar = await readyPhoto(initial.id, 'AVATAR');
  const { sellerProfile: submitted } = await sellers.submit(
    user,
    initial.contentVersion,
  );
  const approved = await sellers.moderate(admin, initial.id, {
    status: 'APPROVED',
    expectedVersion: submitted.contentVersion,
  });
  await finishPublic(avatar.id);
  return { user, admin, author: approved, avatar };
}
async function draftWork(
  user: Awaited<ReturnType<typeof actor>>,
  authorId: string,
  title: string,
) {
  const category = await prisma.category.findUniqueOrThrow({
    where: { slug: 'other' },
  });
  const { product } = await products.create(user, {
    title,
    categoryId: category.id,
    uniqueness: '1 of 5',
    materials: 'Clay',
  });
  const cover = await readyPhoto(authorId, 'WORK_PHOTO', product.id);
  return { product, cover, category };
}
const query = { page: 1, limit: 20, sort: 'newest' as const };
const conflict = { status: 409, apiCode: 'PRODUCT_STATE_CONFLICT' };
const stale = { status: 409, apiCode: 'conflict' };
const forbidden = { status: 403, apiCode: 'forbidden' };
const missing = { status: 404, apiCode: 'not_found' };
const inSale = { status: 409, apiCode: 'PRODUCT_IN_SALE' };
describe('direct catalog state and projections', () => {
  it('creates one author; rejects unavailable accounts and incomplete review without changing the saved draft', async () => {
    const user = await actor();
    const admin = await actor('ADMIN');
    const stranger = await actor();
    const unverified = await actor();
    const banned = await actor();
    await prisma.user.update({
      where: { id: unverified.id },
      data: { emailVerifiedAt: null },
    });
    await prisma.user.update({
      where: { id: banned.id },
      data: { status: 'BANNED' },
    });
    await expect(sellers.create(unverified, {})).rejects.toMatchObject({
      status: 403,
      apiCode: 'EMAIL_VERIFICATION_REQUIRED',
    });
    await expect(sellers.create(banned, {})).rejects.toMatchObject(forbidden);
    expect(
      await prisma.author.count({
        where: { userId: { in: [unverified.id, banned.id] } },
      }),
    ).toBe(0);

    const results = await Promise.all([
      sellers.create(user, {}),
      sellers.create(user, { fullName: 'Retry payload' }),
    ]);
    expect(results[0]!.sellerProfile).toEqual(results[1]!.sellerProfile);
    expect(await prisma.author.count({ where: { userId: user.id } })).toBe(1);
    const initial = results[0]!.sellerProfile;
    await expect(
      sellers.submit(user, initial.contentVersion),
    ).rejects.toMatchObject(conflict);
    const { sellerProfile: updated } = sellerProfileResponseSchema.parse(
      await sellers.update(user, {
        expectedVersion: initial.contentVersion,
        fullName: 'Author',
        country: 'BY',
      }),
    );
    await expect(
      sellers.update(user, {
        expectedVersion: initial.contentVersion,
        fullName: 'stale',
      }),
    ).rejects.toMatchObject(stale);
    await expect(
      sellers.update(
        { ...user, sessionVersion: 99 },
        {
          expectedVersion: updated.contentVersion,
          fullName: 'stale session',
        },
      ),
    ).rejects.toMatchObject(forbidden);
    await expect(sellers.getMine(stranger.id)).rejects.toMatchObject(missing);
    await expect(
      sellers.moderate(stranger, initial.id, {
        status: 'APPROVED',
        expectedVersion: updated.contentVersion,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      sellers.moderate(admin, initial.id, {
        status: 'APPROVED',
        expectedVersion: updated.contentVersion,
      }),
    ).rejects.toMatchObject(conflict);
    expect(
      await prisma.author.findUniqueOrThrow({ where: { id: initial.id } }),
    ).toMatchObject({
      status: 'DRAFT',
      fullName: updated.fullName,
      contentVersion: updated.contentVersion,
    });

    // Each missing profile field matters independently; complete text is not enough without ready media.
    const bioOnly = (
      await sellers.update(user, {
        expectedVersion: updated.contentVersion,
        biography: 'Maker',
      })
    ).sellerProfile;
    await expect(
      sellers.submit(user, bioOnly.contentVersion),
    ).rejects.toMatchObject(conflict);
    const disciplineOnly = (
      await sellers.update(user, {
        expectedVersion: bioOnly.contentVersion,
        biography: null,
        discipline: 'Ceramics',
      })
    ).sellerProfile;
    await expect(
      sellers.submit(user, disciplineOnly.contentVersion),
    ).rejects.toMatchObject(conflict);
    const complete = (
      await sellers.update(user, {
        expectedVersion: disciplineOnly.contentVersion,
        biography: 'Maker',
      })
    ).sellerProfile;
    await expect(
      sellers.submit(user, complete.contentVersion),
    ).rejects.toMatchObject({ status: 400 });
    expect((await sellers.getMine(user.id)).sellerProfile).toEqual(complete);
    expect(
      await prisma.auditEvent.count({
        where: { targetType: 'AUTHOR', targetId: initial.id },
      }),
    ).toBe(0);

    const abandoned = await abandonedPhoto(
      user,
      initial.id,
      complete.contentVersion,
    );
    // An unfinished reservation is not a ready avatar, and a failed submit must leave it retryable.
    await expect(
      sellers.submit(user, complete.contentVersion),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: abandoned.id },
      }),
    ).toMatchObject({ state: 'STAGING' });
    const avatar = await readyPhoto(initial.id, 'AVATAR');
    const pending = (await sellers.submit(user, complete.contentVersion))
      .sellerProfile;
    await expectDiscarded(abandoned.id);
    expect(pending.avatar?.id).toBe(avatar.id);
    const approved = await sellers.moderate(admin, initial.id, {
      status: 'APPROVED',
      expectedVersion: pending.contentVersion,
    });
    expect(approved).toMatchObject({
      id: initial.id,
      status: 'APPROVED',
      contentVersion: complete.contentVersion + 2,
      publicationReady: false,
    });
    await finishPublic(avatar.id);
    expect(
      (await sellers.getMine(user.id)).sellerProfile.publicationReady,
    ).toBe(true);
    expect(
      await prisma.auditEvent.findMany({
        where: { targetType: 'AUTHOR', targetId: initial.id },
        orderBy: { createdAt: 'asc' },
        select: {
          action: true,
          actorUserId: true,
          oldStatus: true,
          newStatus: true,
        },
      }),
    ).toEqual([
      {
        action: 'AUTHOR_SUBMITTED',
        actorUserId: user.id,
        oldStatus: 'DRAFT',
        newStatus: 'PENDING_REVIEW',
      },
      {
        action: 'AUTHOR_REVIEW',
        actorUserId: admin.id,
        oldStatus: 'PENDING_REVIEW',
        newStatus: 'APPROVED',
      },
    ]);
  });
  it('resumes an exact initial draft, never overwrites newer data, and rejects other owners and invalid publication', async () => {
    const { user, author } = await approvedAuthor();
    const other = await approvedAuthor();
    const draftId = randomUUID();
    const { product } = productResponseSchema.parse(
      await products.create(user, {
        draftId,
        title: 'First',
        uniqueness: 'Unique',
      }),
    );
    const { product: updated } = await products.update(user, product.id, {
      expectedVersion: 0,
      title: 'Saved',
    });
    const retry = await products.create(user, { draftId, title: 'Retry old' });
    expect(retry.product).toEqual(updated);
    expect(await prisma.work.count({ where: { authorId: author.id } })).toBe(1);
    await expect(
      products.create(other.user, {
        draftId,
        title: 'Cross-owner',
      }),
    ).rejects.toMatchObject(conflict);
    await expect(
      products.getProduct(other.user.id, product.id),
    ).rejects.toMatchObject(missing);
    await expect(
      products.update(other.user, product.id, {
        expectedVersion: updated.contentVersion,
        title: 'Cross-owner',
      }),
    ).rejects.toMatchObject(missing);
    await expect(
      products.submit(user, product.id, updated.contentVersion),
    ).rejects.toMatchObject(conflict);
    const disabled = await prisma.category.create({
      data: { slug: 'disabled-test', name: 'Disabled', active: false },
    });
    for (const categoryId of [randomUUID(), disabled.id]) {
      await expect(
        products.update(user, product.id, {
          expectedVersion: updated.contentVersion,
          categoryId,
        }),
      ).rejects.toMatchObject(conflict);
    }
    expect((await products.getProduct(user.id, product.id)).product).toEqual(
      updated,
    );
    const category = await prisma.category.findUniqueOrThrow({
      where: { slug: 'other' },
    });
    const complete = (
      await products.update(user, product.id, {
        expectedVersion: updated.contentVersion,
        categoryId: category.id,
      })
    ).product;
    await expect(
      products.submit(user, product.id, complete.contentVersion),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await prisma.auditEvent.count({
        where: { targetType: 'WORK', targetId: product.id },
      }),
    ).toBe(0);
    expect((await products.getProduct(user.id, product.id)).product).toEqual(
      complete,
    );
    const updates = await Promise.allSettled([
      products.update(user, product.id, {
        expectedVersion: complete.contentVersion,
        materials: 'Glass',
      }),
      products.update(user, product.id, {
        expectedVersion: complete.contentVersion,
        materials: 'Wood',
      }),
    ]);
    const winners = updates.filter((result) => result.status === 'fulfilled');
    expect(winners).toHaveLength(1);
    expect(updates.filter((result) => result.status === 'rejected')).toEqual([
      expect.objectContaining({ reason: expect.objectContaining(stale) }),
    ]);
    const saved = winners[0]!.value.product;
    expect(saved.contentVersion).toBe(complete.contentVersion + 1);
    expect((await products.getProduct(user.id, product.id)).product).toEqual(
      saved,
    );
    expect(['Glass', 'Wood']).toContain(saved.materials);
    expect(saved.title).toBe('Saved');
    expect(saved.uniqueness).toBe('Unique');
  });
  it('keeps typed ordered story and edition; stale review and wrong-work image cannot change state', async () => {
    const { user, admin, author } = await approvedAuthor();
    const first = await draftWork(user, author.id, 'Raku unique');
    const second = await draftWork(user, author.id, 'Other work');
    const independentStoryPhoto = await readyPhoto(
      author.id,
      'STORY_PHOTO',
      first.product.id,
    );
    const story = await products.replaceCreationStory(user, first.product.id, {
      expectedVersion: 0,
      blocks: [
        { type: 'HEADING', text: 'Firing' },
        { type: 'IMAGE', mediaAssetId: first.cover.id },
        { type: 'PARAGRAPH', text: 'Made by hand' },
        {
          type: 'IMAGE',
          mediaAssetId: independentStoryPhoto.id,
          altText: 'A sketch',
        },
      ],
    });
    await expect(
      products.replaceCreationStory(user, first.product.id, {
        expectedVersion: story.contentVersion,
        blocks: [{ type: 'IMAGE', mediaAssetId: second.cover.id }],
      }),
    ).rejects.toMatchObject({ status: 400 });
    const saved = await products.getProduct(user.id, first.product.id);
    expect(saved.product.contentVersion).toBe(story.contentVersion);
    expect(saved.product.storyBlocks).toEqual(story.blocks);
    expect(saved.product.storyBlocks.map((block) => block.type)).toEqual([
      'HEADING',
      'IMAGE',
      'PARAGRAPH',
      'IMAGE',
    ]);
    expect(saved.product.uniqueness).toBe('1 of 5');
    await expect(
      portfolio.getWork(first.product.publicId),
    ).rejects.toMatchObject(missing);
    const abandoned = await abandonedPhoto(
      user,
      author.id,
      story.contentVersion,
      first.product.id,
    );
    const { product: pending } = await products.submit(
      user,
      first.product.id,
      story.contentVersion,
    );
    expect(pending.contentVersion).toBe(story.contentVersion + 1);
    expect(pending.images.map((image) => image.id)).toEqual([first.cover.id]);
    expect(pending.storyBlocks).toEqual(story.blocks);
    await expectDiscarded(abandoned.id);
    await expect(
      products.moderate(admin, first.product.id, {
        status: 'APPROVED',
        expectedVersion: story.contentVersion,
      }),
    ).rejects.toMatchObject(stale);
    await expect(
      products.update(user, first.product.id, {
        expectedVersion: pending.contentVersion,
        title: 'Pending edit',
      }),
    ).rejects.toMatchObject(conflict);
    expect(
      (await products.getProduct(user.id, first.product.id)).product,
    ).toEqual(pending);
    expect(
      await prisma.auditEvent.count({
        where: { targetType: 'WORK', targetId: first.product.id },
      }),
    ).toBe(1);
    const approved = await products.moderate(admin, first.product.id, {
      status: 'APPROVED',
      expectedVersion: pending.contentVersion,
    });
    expect(approved.publicationReady).toBe(false);
    await expect(
      portfolio.getWork(first.product.publicId),
    ).rejects.toMatchObject(missing);
    await finishPublic(first.cover.id, 'PREVIEW');
    expect(
      (await portfolio.listWorks({ ...query, q: 'Raku' })).works,
    ).toHaveLength(0);
    await finishPublic(first.cover.id, 'FULL');
    await expect(
      portfolio.getWork(first.product.publicId),
    ).rejects.toMatchObject(missing);
    await finishPublic(independentStoryPhoto.id, 'PREVIEW');
    await expect(
      portfolio.getWork(first.product.publicId),
    ).rejects.toMatchObject(missing);
    await finishPublic(independentStoryPhoto.id, 'FULL');
    const detail = portfolioWorkDetailResponseSchema.parse(
      await portfolio.getWork(first.product.publicId),
    );
    expect(detail.work.creationStory.blocks.map((block) => block.type)).toEqual(
      ['HEADING', 'IMAGE', 'PARAGRAPH', 'IMAGE'],
    );
    expect(detail.work.creationStory.blocks[3]).toMatchObject({
      mediaAssetId: independentStoryPhoto.id,
      altText: 'A sketch',
      position: 3,
    });
    expect(detail.work.uniqueness).toBe('1 of 5');
    const home = await portfolio.home();
    portfolioHomeResponseSchema.parse(home);
    expect(Object.keys(home).sort()).toEqual(['newAuthors', 'newWorks']);
    expect(
      home.newWorks.some((item) => item.work.id === first.product.id),
    ).toBe(true);
    expect(
      home.newWorks.some((item) => item.work.id === second.product.id),
    ).toBe(false);
    expect(JSON.stringify(detail)).not.toContain('fixture/');
    const listing = await portfolio.listWorks({
      ...query,
      categories: [first.category.id],
      q: 'Raku',
    });
    portfolioWorksResponseSchema.parse(listing);
    expect(listing.works).toHaveLength(1);
    expect(Object.keys(listing.works[0]!.work).sort()).toEqual([
      'categoryId',
      'id',
      'images',
      'publicId',
      'publishedAt',
      'sharePath',
      'title',
    ]);
    expect(Object.keys(listing.works[0]!.work.images[0]!).sort()).toEqual([
      'height',
      'id',
      'previewUrl',
      'width',
    ]);
    expect(listing.works[0]!.work.images).toEqual([
      expect.objectContaining({ id: first.cover.id }),
    ]);
    expect(
      (await portfolio.listWorks({ ...query, q: '%' })).works,
    ).toHaveLength(0);
    const { product: withdrawn } = await products.withdraw(
      user,
      first.product.id,
      approved.contentVersion,
    );
    expect(withdrawn.status).toBe('DRAFT');
    const hiddenHome = portfolioHomeResponseSchema.parse(
      await portfolio.home(),
    );
    expect(
      hiddenHome.newWorks.some((item) => item.work.id === first.product.id),
    ).toBe(false);
    await expect(
      portfolio.getWork(first.product.publicId),
    ).rejects.toMatchObject(missing);
    expect(
      await prisma.mediaObject.count({
        where: {
          assetId: first.cover.id,
          tier: 'PUBLIC',
          state: 'DELETE_PENDING',
        },
      }),
    ).toBe(2);
    expect(withdrawn.images).toHaveLength(1);
  });
  it('prevents work/author withdrawal while trade is active and retires only on explicit deletion', async () => {
    const { user, author, admin } = await approvedAuthor();
    const customer = await actor();
    const { product, cover } = await draftWork(user, author.id, 'Trade guard');
    const pending = (await products.submit(user, product.id, 0)).product;
    const approved = await products.moderate(admin, product.id, {
      status: 'APPROVED',
      expectedVersion: pending.contentVersion,
    });
    const startsAt = new Date();
    const listing = await prisma.listing.create({
      data: {
        workId: product.id,
        type: 'FIXED',
        status: 'LIVE',
        currency: 'BYN',
        priceMinor: 100,
        startsAt,
      },
    });
    await expect(
      products.hide(user, product.id, approved.contentVersion),
    ).rejects.toMatchObject(inSale);
    await expect(
      sellers.withdraw(user, author.contentVersion),
    ).rejects.toMatchObject(inSale);
    expect((await products.getProduct(user.id, product.id)).product).toEqual(
      approved,
    );
    expect(
      await prisma.author.findUniqueOrThrow({ where: { id: author.id } }),
    ).toMatchObject({
      status: 'APPROVED',
      contentVersion: author.contentVersion,
    });
    expect(
      await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } }),
    ).toEqual(listing);
    expect(
      await prisma.auditEvent.count({
        where: { targetType: 'WORK', targetId: product.id },
      }),
    ).toBe(2);
    await prisma.listing.update({
      where: { id: listing.id },
      data: { status: 'ENDED', endedAt: new Date() },
    });
    const order = await prisma.order.create({
      data: {
        publicId: new PublicIdService().generate(),
        dealCode: '123456',
        listingId: listing.id,
        workId: product.id,
        sellerUserId: user.id,
        buyerUserId: customer.id,
        source: 'FIXED_PURCHASE',
        currency: 'BYN',
        amountMinor: 100,
        status: 'ACTIVE',
        contactDeadlineAt: new Date(Date.now() + 3600_000),
        idempotencyKey: 'fixed-test',
        workTitleSnapshot: 'Trade guard',
        workPublicIdSnapshot: product.publicId,
        sellerNameSnapshot: 'Maker',
        coverAssetIdSnapshot: cover.id,
      },
    });
    await expect(
      products.withdraw(user, product.id, approved.contentVersion),
    ).rejects.toMatchObject(inSale);
    expect((await products.getProduct(user.id, product.id)).product).toEqual(
      approved,
    );
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: order.id } }),
    ).toEqual(order);
    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await products.remove(user, product.id, approved.contentVersion);
    expect(
      await prisma.work.findUniqueOrThrow({ where: { id: product.id } }),
    ).toMatchObject({ status: 'ARCHIVED' });
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: order.id } }),
    ).toMatchObject({ coverAssetIdSnapshot: cover.id });
    expect(
      await prisma.mediaObject.findFirst({
        where: { assetId: cover.id, variant: 'PREVIEW', tier: 'PRIVATE' },
      }),
    ).toMatchObject({ state: 'READY' });
    expect(
      await prisma.mediaAsset.findUniqueOrThrow({ where: { id: cover.id } }),
    ).toMatchObject({ state: 'RETIRED' });
    await expect(
      products.getProduct(user.id, product.id),
    ).rejects.toMatchObject(missing);
    await expect(
      products.moderate(admin, product.id, {
        status: 'APPROVED',
        expectedVersion: approved.contentVersion + 1,
      }),
    ).rejects.toMatchObject(missing);
    expect(
      await prisma.auditEvent.count({
        where: { targetType: 'WORK', targetId: product.id },
      }),
    ).toBe(3);
  });
  it('pages only this author’s saved cabinet works', async () => {
    const { user, author } = await approvedAuthor();
    const one = await draftWork(user, author.id, 'One');
    const two = await draftWork(user, author.id, 'Two');
    const another = await approvedAuthor();
    await draftWork(another.user, another.author.id, 'Not owned');
    const first = await portfolio.cabinetWorks(user.id, { page: 1, limit: 1 });
    const second = await portfolio.cabinetWorks(user.id, { page: 2, limit: 1 });
    expect(first.pagination.hasMore).toBe(true);
    expect(second.pagination.hasMore).toBe(false);
    expect(
      [...first.works, ...second.works].map((item) => item.id).sort(),
    ).toEqual([one.product.id, two.product.id].sort());
  });
  it('returns a review with reason, restores the same draft, and publishes only the new version', async () => {
    const { user, admin, author } = await approvedAuthor();
    const { product, cover } = await draftWork(user, author.id, 'Returned');
    const pending = (await products.submit(user, product.id, 0)).product;
    const returned = await products.moderate(admin, product.id, {
      status: 'DRAFT',
      expectedVersion: pending.contentVersion,
      reason: 'Add provenance',
    });
    expect(returned).toMatchObject({
      status: 'DRAFT',
      lastModerationReason: 'Add provenance',
      id: product.id,
    });
    expect(
      (await products.getProduct(user.id, product.id)).product.images[0]?.id,
    ).toBe(cover.id);
    const edited = (
      await products.update(user, product.id, {
        expectedVersion: returned.contentVersion,
        provenance: 'Own studio',
      })
    ).product;
    const pendingAgain = (
      await products.submit(user, product.id, edited.contentVersion)
    ).product;
    await expect(
      products.moderate(admin, product.id, {
        status: 'APPROVED',
        expectedVersion: pending.contentVersion,
      }),
    ).rejects.toMatchObject(stale);
    expect((await products.getProduct(user.id, product.id)).product).toEqual(
      pendingAgain,
    );
    expect(
      await prisma.auditEvent.count({
        where: { targetType: 'WORK', targetId: product.id },
      }),
    ).toBe(3);
    const approved = await products.moderate(admin, product.id, {
      status: 'APPROVED',
      expectedVersion: pendingAgain.contentVersion,
    });
    await finishPublic(cover.id);
    expect((await portfolio.getWork(product.publicId)).work.provenance).toBe(
      'Own studio',
    );
    const hidden = (
      await products.hide(user, product.id, approved.contentVersion)
    ).product;
    expect(hidden).toMatchObject({ id: product.id, status: 'ARCHIVED' });
    await expect(portfolio.getWork(product.publicId)).rejects.toMatchObject(
      missing,
    );
    const reopened = (
      await products.unhide(user, product.id, hidden.contentVersion)
    ).product;
    expect(reopened).toMatchObject({
      id: product.id,
      status: 'DRAFT',
      provenance: 'Own studio',
      publicationReady: false,
    });
    await expect(portfolio.getWork(product.publicId)).rejects.toMatchObject(
      missing,
    );
  });
  it('filters public author/work pages and keeps stable ordering on equal publication times', async () => {
    const { user, admin, author } = await approvedAuthor();
    await prisma.author.update({
      where: { id: author.id },
      data: { city: 'Minsk', discipline: 'Ceramics' },
    });
    const created = [];
    for (const title of ['Stable one', 'Stable two']) {
      const { product, cover, category } = await draftWork(
        user,
        author.id,
        title,
      );
      const pending = (await products.submit(user, product.id, 0)).product;
      await products.moderate(admin, product.id, {
        status: 'APPROVED',
        expectedVersion: pending.contentVersion,
      });
      await finishPublic(cover.id);
      await prisma.work.update({
        where: { id: product.id },
        data: { publishedAt: new Date('2026-10-01T10:00:00Z') },
      });
      created.push({ product, category });
    }
    const filter = {
      ...query,
      q: 'Stable',
      materials: ['Clay'],
      categories: [created[0]!.category.id],
      limit: 1,
    };
    const page1 = await portfolio.listWorks(filter);
    const page2 = await portfolio.listWorks({ ...filter, page: 2 });
    expect(page1.pagination.hasMore).toBe(true);
    expect(page2.pagination.hasMore).toBe(false);
    expect(
      [...page1.works, ...page2.works].map((item) => item.work.id),
    ).toEqual(
      created
        .map(({ product }) => product.id)
        .sort()
        .reverse(),
    );
    const authors = await portfolio.listAuthors({
      page: 1,
      limit: 10,
      sort: 'name',
      q: 'Makers ' + user.id,
      city: 'Minsk',
      tag: 'Ceramics',
    });
    expect(authors.authors).toHaveLength(1);
    expect(authors.authors[0]!.workCount).toBe(2);
    const detail = await portfolio.getAuthor(
      authors.authors[0]!.author.slug,
      query,
    );
    expect(detail.works).toHaveLength(2);
    expect(detail.author).not.toHaveProperty('userId');
    expect((await portfolio.facets()).materials).toContain('Clay');
    await prisma.user.update({
      where: { id: user.id },
      data: { status: 'BANNED' },
    });
    await expect(
      portfolio.getAuthor(authors.authors[0]!.author.slug, query),
    ).rejects.toMatchObject(missing);
    expect((await portfolio.listWorks(filter)).works).toHaveLength(0);
  });
  it('retries a real public identifier collision without duplicating the draft', async () => {
    const { user, author } = await approvedAuthor();
    const { product } = await draftWork(user, author.id, 'Existing');
    const fresh = new PublicIdService().generate();
    class CollidingIds extends PublicIdService {
      private first = true;
      override generate() {
        if (this.first) {
          this.first = false;
          return product.publicId;
        }
        return fresh;
      }
    }
    const service = new ProductsService(prisma, new CollidingIds());
    const draftId = randomUUID();
    const newDraft = (await service.create(user, { draftId, title: 'New' }))
      .product;
    expect(newDraft).toMatchObject({ id: draftId, publicId: fresh });
    expect(await prisma.work.count({ where: { authorId: author.id } })).toBe(2);
  });
});
