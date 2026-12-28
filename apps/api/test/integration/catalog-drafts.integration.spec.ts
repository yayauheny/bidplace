import { randomUUID } from 'node:crypto';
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
import { CategoriesService } from '../../src/categories/categories.service';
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
async function finishPublic(assetId: string) {
  const objects = await prisma.mediaObject.findMany({
    where: { assetId, tier: 'PUBLIC', state: 'PLANNED' },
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
  expect(approved.publicationReady).toBe(false);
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
describe('direct catalog state and projections', () => {
  it('creates exactly one partial author and checks version, email, ownership and moderator status', async () => {
    const user = await actor();
    const admin = await actor('ADMIN');
    const stranger = await actor();
    const results = await Promise.all([
      sellers.create(user, {}),
      sellers.create(user, { fullName: 'Retry payload' }),
    ]);
    expect(results[0]!.sellerProfile.id).toBe(results[1]!.sellerProfile.id);
    expect(await prisma.author.count({ where: { userId: user.id } })).toBe(1);
    const initial = results[0]!.sellerProfile;
    await expect(
      sellers.submit(user, initial.contentVersion),
    ).rejects.toThrow();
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
    ).rejects.toThrow('Content changed');
    await expect(
      sellers.update(
        { ...user, sessionVersion: 99 },
        { expectedVersion: updated.contentVersion, fullName: 'stale session' },
      ),
    ).rejects.toThrow();
    await expect(sellers.getMine(stranger.id)).rejects.toThrow();
    await expect(
      sellers.moderate(stranger, initial.id, {
        status: 'APPROVED',
        expectedVersion: updated.contentVersion,
      }),
    ).rejects.toThrow();
    await expect(
      sellers.moderate(admin, initial.id, {
        status: 'APPROVED',
        expectedVersion: updated.contentVersion,
      }),
    ).rejects.toThrow();
    // With name, country, slug and a READY avatar, partial vetting still refuses submission.
    await readyPhoto(initial.id, 'AVATAR');
    await expect(
      sellers.submit(user, updated.contentVersion),
    ).rejects.toThrow();
    const bioOnly = (
      await sellers.update(user, {
        expectedVersion: updated.contentVersion,
        biography: 'Maker',
      })
    ).sellerProfile;
    await expect(
      sellers.submit(user, bioOnly.contentVersion),
    ).rejects.toThrow();
    const complete = (
      await sellers.update(user, {
        expectedVersion: bioOnly.contentVersion,
        discipline: 'Ceramics',
      })
    ).sellerProfile;
    await expect(
      sellers.submit(user, complete.contentVersion),
    ).resolves.toMatchObject({ sellerProfile: { status: 'PENDING_REVIEW' } });
  });
  it('resumes an exact initial draft, never overwrites newer data, and rejects other owners', async () => {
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
    expect(retry.product).toMatchObject({
      id: product.id,
      title: 'Saved',
      contentVersion: updated.contentVersion,
      uniqueness: 'Unique',
    });
    expect(await prisma.work.count({ where: { authorId: author.id } })).toBe(1);
    await expect(
      products.create(other.user, { draftId, title: 'Cross-owner' }),
    ).rejects.toThrow();
    await expect(
      products.getProduct(other.user.id, product.id),
    ).rejects.toThrow();
    await expect(
      products.update(other.user, product.id, {
        expectedVersion: updated.contentVersion,
        title: 'Cross-owner',
      }),
    ).rejects.toThrow();
    await expect(
      products.update(user, product.id, {
        expectedVersion: updated.contentVersion,
        categoryId: randomUUID(),
      }),
    ).rejects.toThrow();
    const updates = await Promise.allSettled([
      products.update(user, product.id, {
        expectedVersion: updated.contentVersion,
        materials: 'Glass',
      }),
      products.update(user, product.id, {
        expectedVersion: updated.contentVersion,
        materials: 'Wood',
      }),
    ]);
    expect(
      updates.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
  });
  it('keeps typed ordered story and edition; stale review and wrong-work image cannot change state', async () => {
    const { user, admin, author } = await approvedAuthor();
    const first = await draftWork(user, author.id, 'Raku unique');
    const second = await draftWork(user, author.id, 'Other work');
    const story = await products.replaceCreationStory(user, first.product.id, {
      expectedVersion: 0,
      blocks: [
        { type: 'HEADING', text: 'Firing' },
        { type: 'IMAGE', mediaAssetId: first.cover.id },
        { type: 'PARAGRAPH', text: 'Made by hand' },
      ],
    });
    await expect(
      products.replaceCreationStory(user, first.product.id, {
        expectedVersion: story.contentVersion,
        blocks: [{ type: 'IMAGE', mediaAssetId: second.cover.id }],
      }),
    ).rejects.toThrow();
    const saved = await products.getProduct(user.id, first.product.id);
    expect(saved.product.storyBlocks.map((block) => block.type)).toEqual([
      'HEADING',
      'IMAGE',
      'PARAGRAPH',
    ]);
    expect(saved.product.uniqueness).toBe('1 of 5');
    await expect(portfolio.getWork(first.product.publicId)).rejects.toThrow();
    const { product: pending } = await products.submit(
      user,
      first.product.id,
      story.contentVersion,
    );
    await expect(
      products.moderate(admin, first.product.id, {
        status: 'APPROVED',
        expectedVersion: story.contentVersion,
      }),
    ).rejects.toThrow('Content changed');
    await expect(
      products.update(user, first.product.id, {
        expectedVersion: pending.contentVersion,
        title: 'Pending edit',
      }),
    ).rejects.toThrow();
    const approved = await products.moderate(admin, first.product.id, {
      status: 'APPROVED',
      expectedVersion: pending.contentVersion,
    });
    expect(approved.publicationReady).toBe(false);
    await expect(portfolio.getWork(first.product.publicId)).rejects.toThrow();
    await finishPublic(first.cover.id);
    const detail = portfolioWorkDetailResponseSchema.parse(
      await portfolio.getWork(first.product.publicId),
    );
    expect(detail.work.creationStory.blocks.map((block) => block.type)).toEqual(
      ['HEADING', 'IMAGE', 'PARAGRAPH'],
    );
    expect(detail.work.uniqueness).toBe('1 of 5');
    const home = portfolioHomeResponseSchema.parse(await portfolio.home());
    expect(
      home.newWorks.some((item) => item.work.id === first.product.id),
    ).toBe(true);
    expect(
      home.newWorks.some((item) => item.work.id === second.product.id),
    ).toBe(false);
    expect(home).not.toHaveProperty('curatorSelection');
    expect(JSON.stringify(detail)).not.toContain('fixture/');
    const listing = portfolioWorksResponseSchema.parse(
      await portfolio.listWorks({
        ...query,
        categories: [first.category.id],
        q: 'Raku',
      }),
    );
    expect(listing.works).toHaveLength(1);
    expect(listing.works[0]!.work).not.toHaveProperty('story');
    expect(listing.works[0]!.work.images[0]).not.toHaveProperty('fullUrl');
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
    await expect(portfolio.getWork(first.product.publicId)).rejects.toThrow();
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
    ).rejects.toThrow('Active trade');
    await expect(sellers.withdraw(user, author.contentVersion)).rejects.toThrow(
      'Active trade',
    );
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
    ).rejects.toThrow('Active trade');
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
    await expect(products.getProduct(user.id, product.id)).rejects.toThrow();
  });
  it('reads fixed categories and bounded author/cabinet pagination without term data', async () => {
    const cats = await new CategoriesService(prisma).listCategories();
    expect(cats.categories).toHaveLength(18);
    expect(cats.categories.some((category) => category.slug === 'other')).toBe(
      true,
    );
    const { user, author } = await approvedAuthor();
    await draftWork(user, author.id, 'One');
    await draftWork(user, author.id, 'Two');
    const first = await portfolio.cabinetWorks(user.id, { page: 1, limit: 1 });
    const second = await portfolio.cabinetWorks(user.id, { page: 2, limit: 1 });
    expect(first.pagination.hasMore).toBe(true);
    expect(second.pagination.hasMore).toBe(false);
    expect(first.works[0]!.id).not.toBe(second.works[0]!.id);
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
    ).rejects.toThrow('Content changed');
    await products.moderate(admin, product.id, {
      status: 'APPROVED',
      expectedVersion: pendingAgain.contentVersion,
    });
    await finishPublic(cover.id);
    expect((await portfolio.getWork(product.publicId)).work.provenance).toBe(
      'Own studio',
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
    expect(page1.works[0]!.work.id).not.toBe(page2.works[0]!.work.id);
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
    ).rejects.toThrow();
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
