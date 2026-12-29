import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { PrismaClient } from '../../../../packages/database/dist/index.js';
import { currentBidRuleVersion } from '@bidplace/contracts';
import { assertFixtureDatabaseIsolation, e2eDatabaseURL } from './e2e-env';

const password = 'password123';
// Synthetic test login only (hashing on every seed would dominate visual suite time).
const passwordHash =
  '$argon2id$v=19$m=65536,t=3,p=4$Hv01HhuWHyFmMIRCcxhH3w$9dvY3hECfoulYwe4VEPwWEJ4OHvYCCYbiw685vNdLZM';
export type E2EUser = { id: string; email: string; password: string };
const nonce = () => randomUUID().replaceAll('-', '').slice(0, 11);
async function database<T>(fn: (prisma: PrismaClient) => Promise<T>) {
  assertFixtureDatabaseIsolation(e2eDatabaseURL);
  const prisma = new PrismaClient({
    datasources: { db: { url: e2eDatabaseURL } },
  });
  try {
    return await fn(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
async function account(
  db: PrismaClient,
  label = 'buyer',
  opts: {
    slug?: string;
    email?: string;
    verified?: boolean;
    admin?: boolean;
  } = {},
) {
  const slug = opts.slug ?? label + '-' + nonce(),
    email = opts.email ?? slug + '@example.test';
  const user = await db.user.create({
    data: {
      slug,
      email,
      passwordHash,
      displayName: slug,
      contactTelegram: '@test_' + label,
      role: opts.admin ? 'ADMIN' : 'USER',
      emailVerifiedAt: opts.verified === false ? null : new Date(),
    },
  });
  return { id: user.id, email, password, slug };
}
// Use the actual API local object store: the photo loaded in a browser is a real file,
// not an invented third-party CDN URL. These fixtures never connect to R2.
async function image(
  db: PrismaClient,
  authorId: string,
  workId: string | null,
  published: boolean,
) {
  const requireApi = createRequire(
    resolve(__dirname, '../../../api/package.json'),
  );
  const storage = requireApi('./dist/core/media/media-object-store.js') as {
    LocalMediaObjectStore: {
      forDatabase(url: string): {
        put(
          tier: string,
          key: string,
          value: { bytes: Buffer; mimeType: string },
          identity: { sha256: string; byteLength: number; mimeType: string },
        ): Promise<void>;
      };
    };
  };
  const store = storage.LocalMediaObjectStore.forDatabase(e2eDatabaseURL),
    id = randomUUID(),
    bytes = await readFile(resolve(__dirname, '../fixtures/work-photo.webp'));
  const sharp = requireApi('sharp') as (bytes: Buffer) => {
    metadata(): Promise<{ width?: number; height?: number }>;
  };
  const { width, height } = await sharp(bytes).metadata();
  if (!width || !height) throw Error('E2E WebP cannot be decoded');
  const identity = {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteLength: bytes.length,
    mimeType: 'image/webp',
  };
  const variants: [
    'PRIVATE' | 'PUBLIC',
    'SOURCE' | 'PREVIEW' | 'FULL',
    string,
  ][] = [
    ['PRIVATE', 'SOURCE', 'source.webp'],
    ['PRIVATE', 'PREVIEW', 'p2/preview.webp'],
  ];
  if (published) {
    variants.push(['PUBLIC', 'PREVIEW', 'g1/p2/preview.webp']);
    if (workId) variants.push(['PUBLIC', 'FULL', 'g1/p2/full.webp']);
  }
  const objects = await Promise.all(
    variants.map(async ([tier, variant, key]) => {
      const objectKey = 'assets/' + id + '/' + key;
      await store.put(
        tier,
        objectKey,
        { bytes, mimeType: identity.mimeType },
        identity,
      );
      return {
        variant,
        tier,
        pipelineVersion: 'p2',
        state: 'READY' as const,
        publicationGeneration: tier === 'PUBLIC' ? 1 : 0,
        objectKey,
        ...identity,
        width,
        height,
        publicUrl:
          tier === 'PUBLIC'
            ? '/api/images/' + id + '?variant=' + variant + '&generation=1'
            : null,
      };
    }),
  );
  await db.mediaAsset.create({
    data: {
      id,
      authorId,
      workId,
      kind: workId ? 'WORK_PHOTO' : 'AVATAR',
      position: workId ? 0 : null,
      state: 'READY',
      generation: published ? 1 : 0,
      objects: { create: objects },
    },
  });
}
async function author(
  db: PrismaClient,
  options: {
    status?: 'APPROVED' | 'PENDING_REVIEW';
    fullName?: string;
    city?: string;
    discipline?: string;
    date?: Date;
  } = {},
) {
  const seller = await account(db, 'seller'),
    status = options.status ?? 'APPROVED';
  const profile = await db.author.create({
    data: {
      userId: seller.id,
      fullName: options.fullName ?? 'Тестовый автор ' + seller.slug,
      country: 'BY',
      city: options.city ?? 'Минск',
      discipline: options.discipline ?? 'Живопись',
      bio: 'Тестовая биография автора',
      status,
      publishedAt: status === 'APPROVED' ? (options.date ?? new Date()) : null,
    },
  });
  await image(db, profile.id, null, status === 'APPROVED');
  return { seller, profile };
}
async function work(
  db: PrismaClient,
  authorId: string,
  title: string,
  options: {
    status?: 'APPROVED' | 'PENDING_REVIEW';
    categoryId?: string;
    materials?: string;
    date?: Date;
  } = {},
) {
  const categoryId =
      options.categoryId ??
      (await db.category.findUniqueOrThrow({ where: { slug: 'painting' } })).id,
    status = options.status ?? 'APPROVED';
  const w = await db.work.create({
    data: {
      authorId,
      categoryId,
      publicId: nonce(),
      title,
      description: 'Тестовая работа',
      provenance: 'Работа автора',
      condition: 'Новая',
      transferInfo: 'Лично',
      materials: options.materials ?? 'Бумага',
      status,
      publishedAt: status === 'APPROVED' ? (options.date ?? new Date()) : null,
    },
  });
  await image(db, authorId, w.id, status === 'APPROVED');
  return { id: w.id, publicId: w.publicId, title };
}
// A fresh visual shard starts with one public portfolio, independent of which
// spec runs first. No commerce listing, private contact export or R2 calls.
export function seedPublicPortfolio() {
  return database(async (db) => {
    const { profile } = await author(db, {
      fullName: 'Автор тестового портфолио',
    });
    await work(db, profile.id, 'Работа тестового портфолио');
  });
}
export function createAuctionFixture(
  options: {
    live?: boolean;
    bids?: boolean;
    title?: string;
    additionalTitles?: string[];
  } = {},
) {
  return database(async (db) => {
    const { seller, profile } = await author(db),
      buyerA = await account(db, 'buyer-a'),
      buyerB = await account(db, 'buyer-b');
    const startsAt = new Date(
        Date.now() + (options.live === false ? 30_000 : -5_000),
      ),
      endsAt = new Date(startsAt.getTime() + 86_400_000);
    async function lot(title: string) {
      const product = await work(db, profile.id, title);
      const listing = await db.listing.create({
        data: {
          workId: product.id,
          type: 'AUCTION',
          status: options.live === false ? 'SCHEDULED' : 'LIVE',
          priceMinor: 1000,
          currentPriceMinor: 1000,
          currency: 'BYN',
          startsAt,
          originalEndsAt: endsAt,
          endsAt,
          stepRuleVersion: currentBidRuleVersion('BYN'),
        },
      });
      return { product, listing: { id: listing.id, startsAt, endsAt } };
    }
    const main = await lot(options.title ?? 'Тестовый аукцион ' + nonce());
    for (const title of options.additionalTitles ?? []) await lot(title);
    if (options.bids) {
      await db.$transaction([
        db.bid.createMany({
          data: [
            {
              listingId: main.listing.id,
              bidderUserId: buyerA.id,
              amountMinor: 1100,
              idempotencyKey: nonce(),
            },
            {
              listingId: main.listing.id,
              bidderUserId: buyerB.id,
              amountMinor: 1500,
              idempotencyKey: nonce(),
            },
          ],
        }),
        db.listing.update({
          where: { id: main.listing.id },
          data: { bidCount: 2, currentPriceMinor: 1500 },
        }),
      ]);
    }
    return {
      seller,
      sellerProfileId: profile.id,
      sellerProfile: {
        id: profile.id,
        slug: seller.slug,
        fullName: profile.fullName!,
        privateContact: '@test_seller',
      },
      buyerA,
      buyerB,
      ...main,
    };
  });
}
export type AuctionFixture = Awaited<ReturnType<typeof createAuctionFixture>>;
export function createSellerFixture(
  options: { status?: 'APPROVED' | 'PENDING_REVIEW' } = {},
) {
  return database(async (db) => {
    const { seller } = await author(db, options);
    return {
      seller,
      categoryId: (
        await db.category.findUniqueOrThrow({ where: { slug: 'painting' } })
      ).id,
      slug: seller.slug,
    };
  });
}
export function createApprovedAuthorFixture() {
  return database(async (db) => {
    const { seller, profile } = await author(db);
    return {
      author: seller,
      sellerProfileId: profile.id,
      slug: seller.slug,
      fullName: profile.fullName!,
    };
  });
}
export function createBuyerFixture() {
  return database(async (db) => ({ buyer: await account(db) }));
}
export function createUnverifiedBuyerFixture(input: {
  email: string;
  slug: string;
}) {
  return database(async (db) => ({
    buyer: await account(db, 'buyer', { ...input, verified: false }),
  }));
}
export function createAdminModerationFixture() {
  return database(async (db) => {
    const admin = await account(db, 'admin', { admin: true });
    const pending = await author(db, { status: 'PENDING_REVIEW' });
    const approved = await author(db);
    const product = await work(
      db,
      approved.profile.id,
      'Ожидает проверки ' + nonce(),
      { status: 'PENDING_REVIEW' },
    );
    return {
      admin,
      sellerProfileId: pending.profile.id,
      sellerName: pending.profile.fullName!,
      productId: product.id,
      productTitle: product.title,
    };
  });
}
export type AdminModerationFixture = Awaited<
  ReturnType<typeof createAdminModerationFixture>
>;
export function createIsolatedWorksPaginationFixture() {
  return database(async (db) => {
    const tag = nonce(),
      material = 'e2e-' + tag,
      group = await author(db),
      cat = await db.category.create({
        data: { slug: 'page-' + tag, name: 'Page ' + tag },
      });
    const ids: string[] = [];
    for (let i = 0; i < 13; i++)
      ids.push(
        (
          await work(db, group.profile.id, material + ' ' + i, {
            categoryId: cat.id,
            materials: material,
            date: new Date(Date.now() - i * 1000),
          })
        ).publicId,
      );
    const cleanup = () =>
      database(async (db) => {
        await db.work.updateMany({
          where: { authorId: group.profile.id },
          data: { status: 'ARCHIVED' },
        });
        await db.category.update({
          where: { id: cat.id },
          data: { active: false },
        });
      });
    return {
      categoryId: cat.id,
      material,
      pageTwoPublicId: ids[12]!,
      publicIds: ids,
      cleanup,
    };
  });
}
export function createIsolatedAuthorsPaginationFixture() {
  return database(async (db) => {
    const tag = 'e2e-' + nonce(),
      city = 'City ' + tag,
      searchQuery = 'Page ' + tag;
    const ids: string[] = [],
      slugs: string[] = [];
    for (let i = 0; i < 9; i++) {
      const a = await author(db, {
        fullName: searchQuery + ' ' + i,
        city,
        discipline: tag,
        date: new Date(Date.now() - i * 1000),
      });
      ids.push(a.profile.id);
      slugs.push(a.seller.slug);
    }
    const cleanup = () =>
      database(async (db) => {
        await db.author.updateMany({
          where: { id: { in: ids } },
          data: { status: 'SUSPENDED' },
        });
      });
    return { tag, city, searchQuery, pageTwoSlug: slugs[8]!, slugs, cleanup };
  });
}
