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
  it('creates exactly the fixed catalog; no demo accounts, works, auctions or orders', async () => {
    const db = context.prisma;
    const categories = await db.category.findMany({ orderBy: { slug: 'asc' } });
    expect(categories).toHaveLength(18);
    expect(
      categories.find((category) => category.slug === 'other'),
    ).toMatchObject({ name: 'Другое', active: true });
    expect([
      await db.user.count(),
      await db.author.count(),
      await db.work.count(),
      await db.listing.count(),
      await db.bid.count(),
      await db.order.count(),
    ]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(runSeed('local')).toContain('Demo seeding is disabled');
    expect(await db.category.findMany({ orderBy: { slug: 'asc' } })).toEqual(
      categories,
    );
    expect(await db.user.count()).toBe(0);
  });
  it('never overwrites existing records even when old destructive flags are supplied', async () => {
    const db = context.prisma;
    const user = await db.user.create({
      data: { email: 'seed-preserve@catalog.test' },
    });
    const categories = await db.category.findMany({ orderBy: { slug: 'asc' } });
    expect(runSeed('prod')).toContain('Demo seeding is disabled');
    expect(runSeed('local')).toContain('Demo seeding is disabled');
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toEqual(
      user,
    );
    expect(await db.category.findMany({ orderBy: { slug: 'asc' } })).toEqual(
      categories,
    );
    expect(await db.user.count()).toBe(1);
    expect(await db.work.count()).toBe(0);
  });
});
