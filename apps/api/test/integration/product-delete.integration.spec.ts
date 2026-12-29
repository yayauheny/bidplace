import './commerce-legal-fixture';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ApiErrorCode } from '@bidplace/contracts';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';
import {
  commerceActor,
  commerceWork,
  immediateAuction,
} from './commerce-fixture';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { ProductsService } from '../../src/products/products.service';
import { mutationActor } from '../../src/products/product-write-guard';
import { commerceServices } from './commerce-test-services';
let db: IntegrationDatabaseContext;
let http: HttpTestApp;
let passwordHash: string;
const password = 'Synthetic-Work-Owner-731';
beforeAll(async () => {
  db = await createIntegrationDatabaseContext();
  http = await createHttpTestApp(db.databaseUrl);
  passwordHash = await http.app.get(PasswordHasherService).hash(password);
});
afterAll(async () => {
  try {
    await http?.close();
  } finally {
    await db?.cleanup();
  }
});
async function login(email: string) {
  const client = new HttpTestClient(http.baseUrl);
  expect((await client.post('/auth/login', { email, password })).ok).toBe(true);
  return client;
}
it('requires a current owner; tombstones once, retires media and preserves the audit record', async () => {
  const owner = await commerceActor(db.prisma, 'USER', passwordHash),
    stranger = await commerceActor(db.prisma, 'USER', passwordHash);
  const work = await commerceWork(db.prisma, owner);
  const remove = (client: HttpTestClient, expectedVersion: number) =>
    client.request('/products/' + work.id, {
      method: 'DELETE',
      body: { expectedVersion },
    });
  expect((await remove(new HttpTestClient(http.baseUrl), 0)).status).toBe(401);
  expect((await remove(await login(stranger.email), 0)).status).toBe(404);
  const client = await login(owner.email);
  expect((await remove(client, work.contentVersion + 1)).status).toBe(409);
  expect((await remove(client, work.contentVersion)).status).toBe(204);
  expect((await remove(client, work.contentVersion)).status).toBe(404);
  expect(
    await db.prisma.work.findUniqueOrThrow({
      where: { id: work.id },
      select: { status: true, deletedAt: true, contentVersion: true },
    }),
  ).toEqual({
    status: 'ARCHIVED',
    deletedAt: expect.any(Date),
    contentVersion: work.contentVersion + 1,
  });
  expect(
    await db.prisma.mediaAsset.count({
      where: { workId: work.id, state: { not: 'RETIRED' } },
    }),
  ).toBe(0);
  expect(
    await db.prisma.auditEvent.count({
      where: { targetType: 'WORK', targetId: work.id, action: 'WORK_REMOVE' },
    }),
  ).toBe(1);
  expect((await client.get('/works/' + work.publicId)).status).toBe(404);
});
it('serializes competing listing creation vs deletion: neither an orphaned lot nor a disappeared active work', async () => {
  const owner = await commerceActor(db.prisma),
    work = await commerceWork(db.prisma, owner),
    products = http.app.get(ProductsService);
  const [listing, deleted] = await Promise.allSettled([
    commerceServices(db.prisma).listings.create(
      owner,
      work.id,
      immediateAuction,
    ),
    products.remove(mutationActor(owner), work.id, work.contentVersion),
  ]);
  expect(
    [listing, deleted].filter((v) => v.status === 'fulfilled'),
  ).toHaveLength(1);
  const current = await db.prisma.work.findUniqueOrThrow({
    where: { id: work.id },
  });
  expect(
    await db.prisma.listing.count({
      where: { workId: work.id, status: 'LIVE' },
    }),
  ).toBe(listing.status === 'fulfilled' ? 1 : 0);
  if (listing.status === 'fulfilled') {
    expect(current.deletedAt).toBeNull();
    await expect(
      products.remove(mutationActor(owner), work.id, work.contentVersion),
    ).rejects.toMatchObject({ apiCode: ApiErrorCode.PRODUCT_IN_SALE });
  } else expect(current.deletedAt).toEqual(expect.any(Date));
});
it('serializes competing saves and never accepts a delayed edit after removal', async () => {
  const owner = await commerceActor(db.prisma),
    work = await commerceWork(db.prisma, owner);
  await db.prisma.work.update({
    where: { id: work.id },
    data: { status: 'DRAFT', publishedAt: null },
  });
  const products = http.app.get(ProductsService),
    actor = mutationActor(owner);
  const writes = await Promise.allSettled(
    ['First draft', 'Second draft'].map((title) =>
      products.update(actor, work.id, { title, expectedVersion: 0 }),
    ),
  );
  expect(writes.filter((w) => w.status === 'fulfilled')).toHaveLength(1);
  const saved = await db.prisma.work.findUniqueOrThrow({
    where: { id: work.id },
  });
  expect(saved.contentVersion).toBe(1);
  expect(['First draft', 'Second draft']).toContain(saved.title);
  await products.remove(actor, work.id, 1);
  await expect(
    products.update(actor, work.id, {
      title: 'Late write',
      expectedVersion: 1,
    }),
  ).rejects.toThrow();
  expect(
    await db.prisma.work.findUniqueOrThrow({ where: { id: work.id } }),
  ).toMatchObject({
    title: saved.title,
    status: 'ARCHIVED',
    contentVersion: 2,
  });
});
