import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { categoryListResponseSchema, portfolioHomeResponseSchema } from '@bidplace/contracts';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { createHttpTestApp, HttpTestClient, type HttpTestApp } from './http-test-app';
import { createIntegrationDatabaseContext, type IntegrationDatabaseContext } from './test-database';

let database: IntegrationDatabaseContext;
let http: HttpTestApp;
const baselineGateSql = readFileSync(resolve(__dirname, '../../../../scripts/cloudflare/baseline-gate.sql'), 'utf8');

beforeAll(async () => {
  if (!process.env.INTEGRATION_DATABASE_URL)
    throw new Error('Explicit disposable integration database URL required');
  database = await createIntegrationDatabaseContext();
  http = await createHttpTestApp(database.databaseUrl);
});

afterAll(async () => {
  try { await http?.close(); }
  finally { await database?.cleanup(); }
});

it('serves the real baseline without legacy routes or a startup seed', async () => {
  const guest = new HttpTestClient(http.baseUrl);
  expect((await guest.get('/health/ready')).status).toBe(200);
  const seeded = await database.prisma.category.findMany({ where: { active: true } });
  const response = await guest.get('/categories');
  expect(response.status).toBe(200);
  const categories = categoryListResponseSchema.parse(await response.json()).categories;
  expect(categories.map((category) => category.slug).sort()).toEqual(
    seeded.map((category) => category.slug).sort(),
  );
  expect(categories).toHaveLength(18);
  expect(await database.prisma.author.count()).toBe(0);
  expect(await database.prisma.work.count()).toBe(0);

  for (const route of ['/works', '/authors', '/portfolio/home', '/portfolio/facets']) {
    const publicResponse = await guest.get(route);
    expect(publicResponse.status, route).toBe(200);
    expect(publicResponse.headers.get('Cache-Control'), route).toBe('no-store');
    if (route === '/portfolio/home')
      expect(portfolioHomeResponseSchema.parse(await publicResponse.json())).toEqual({ newWorks: [], newAuthors: [] });
  }
  expect((await guest.get('/countries')).status).toBe(200);
  expect((await guest.get('/admin/users')).status).toBe(401);
  for (const route of ['/me/favorites', '/me/notification-settings', '/works/missing/lot']) {
    expect((await guest.get(route)).status, route).toBe(404);
  }
  expect((await guest.post('/analytics/web-events', {})).status).toBe(404);
  const credentials = { email: 'gate-admin@bidplace.test', password: 'synthetic-admin-password' };
  await database.prisma.user.create({ data: {
    email: credentials.email, role: 'ADMIN', emailVerifiedAt: new Date(), slug: 'gate-admin',
    passwordHash: await new PasswordHasherService().hash(credentials.password),
  } });
  const moderator = new HttpTestClient(http.baseUrl);
  expect((await moderator.post('/auth/login', credentials)).status).toBe(201);
  expect((await moderator.get(`/admin/users?email=${encodeURIComponent(credentials.email)}`)).status).toBe(200);
  expect((await moderator.put('/admin/curator-selection', {})).status).toBe(404);
});

it('the real release gate refuses an incomplete migration ledger or an approved author with no account slug', async () => {
  await expect(database.prisma.$executeRawUnsafe(baselineGateSql)).resolves.toBeDefined();
  await expect(database.prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE _prisma_migrations SET rolled_back_at = now()
      WHERE migration_name = '20261228000200_media'`;
    await tx.$executeRawUnsafe(baselineGateSql);
  })).rejects.toThrow(/baseline_migration_missing/);
  await expect(database.prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { email: 'gate-author@bidplace.test' } });
    await tx.author.create({ data: {
      userId: user.id, status: 'APPROVED', fullName: 'Synthetic author',
      country: 'BY', publishedAt: new Date(),
    } });
    await tx.$executeRawUnsafe(baselineGateSql);
  })).rejects.toThrow(/approved_author_slug_missing/);
});

it('rejects a stale tab creating a brand-new work under another author cookie', async () => {
  const password = 'synthetic-actor-password';
  const hash = await new PasswordHasherService().hash(password);
  async function author(label: string) {
    const user = await database.prisma.user.create({ data: {
      email: `${label}@bidplace.test`, slug: label, emailVerifiedAt: new Date(), passwordHash: hash,
    } });
    const profile = await database.prisma.author.create({ data: {
      userId: user.id, status: 'APPROVED', fullName: label, country: 'BY',
      discipline: 'Ceramics', bio: 'Synthetic author profile', publishedAt: new Date(),
    } });
    return { user, profile };
  }
  const a = await author('actor-author-a');
  const b = await author('actor-author-b');
  const client = new HttpTestClient(http.baseUrl);
  const login = (email: string) => client.post('/auth/login', { email, password });
  const old = await login(a.user.email);
  expect(old.status).toBe(201);
  const oldBinding = old.headers.get('x-bidplace-session')!;
  const current = await login(b.user.email);
  expect(current.status).toBe(201);
  expect(current.headers.get('x-bidplace-session')).not.toBe(oldBinding);
  const category = await database.prisma.category.findUniqueOrThrow({ where: { slug: 'other' } });
  const input = { title: 'New work', categoryId: category.id, materials: 'Clay' };
  const staleHeaders = { 'x-bidplace-session': oldBinding };
  const stale = await client.request('/products', { method: 'POST', headers: staleHeaders, body: input });
  expect(stale.status).toBe(401);
  expect(await stale.json()).toMatchObject({ code: 'SESSION_CHANGED' });
  expect((await client.get('/seller/profile', { headers: staleHeaders })).status).toBe(401);
  expect((await client.request('/auth/logout', { method: 'POST', headers: staleHeaders })).status).toBe(401);
  expect(await database.prisma.work.count({ where: { authorId: { in: [a.profile.id, b.profile.id] } } })).toBe(0);
  const correct = await client.post('/products', input);
  expect(correct.status).toBe(201);
  expect(await database.prisma.work.count({ where: { authorId: a.profile.id } })).toBe(0);
  expect(await database.prisma.work.findMany({ where: { authorId: b.profile.id }, select: { title: true } })).toEqual([{ title: 'New work' }]);
});
