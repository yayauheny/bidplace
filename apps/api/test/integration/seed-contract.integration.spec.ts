import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

let context: IntegrationDatabaseContext;
const repositoryRoot = resolve(__dirname, '../../../..');
const seedPath = resolve(repositoryRoot, 'packages/database/prisma/seed.js');
beforeAll(async () => {
  context = await createIntegrationDatabaseContext();
});
afterAll(async () => {
  await context?.cleanup();
});
function runSeed(appEnv: string) {
  return execFileSync(process.execPath, [seedPath], {
    cwd: resolve(repositoryRoot, 'packages/database'),
    env: {
      NODE_ENV: 'test',
      APP_ENV: appEnv,
      DATABASE_URL: context.databaseUrl,
      ALLOW_DESTRUCTIVE_DEMO_SEED: 'true',
    },
    encoding: 'utf8',
  });
}
describe('clean baseline seed contract', () => {
  it('installs only the fixed catalog; the retired demo seed never changes existing data', async () => {
    const db = context.prisma;
    const categories = await db.category.findMany({ orderBy: { slug: 'asc' } });
    expect(categories.map((category) => category.slug)).toEqual([
      'bags',
      'ceramics',
      'clothing',
      'collage',
      'decorative',
      'drawing',
      'furniture',
      'installation',
      'interior',
      'jewelry',
      'other',
      'painting',
      'photography',
      'printmaking',
      'sculpture',
      'tableware',
      'textile',
      'toys',
    ]);
    expect(categories.every((category) => category.active)).toBe(true);
    expect(categories.find((category) => category.slug === 'other')?.name).toBe(
      'Другое',
    );
    expect([
      await db.user.count(),
      await db.author.count(),
      await db.work.count(),
      await db.listing.count(),
      await db.bid.count(),
      await db.order.count(),
    ]).toEqual([0, 0, 0, 0, 0, 0]);

    const user = await db.user.create({
      data: { email: 'seed-preserve@catalog.test' },
    });
    const author = await db.author.create({ data: { userId: user.id } });
    const work = await db.work.create({
      data: {
        authorId: author.id,
        publicId: 'seedwork001',
        title: 'Saved draft',
        categoryId: categories[0]!.id,
      },
    });
    runSeed('prod');
    runSeed('local');
    expect(await db.user.findMany()).toEqual([user]);
    expect(await db.author.findMany()).toEqual([author]);
    expect(await db.work.findMany()).toEqual([work]);
    expect(await db.category.findMany({ orderBy: { slug: 'asc' } })).toEqual(
      categories,
    );
    expect([
      await db.listing.count(),
      await db.bid.count(),
      await db.order.count(),
    ]).toEqual([0, 0, 0]);
  });
});
