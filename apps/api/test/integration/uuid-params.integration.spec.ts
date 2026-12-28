import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  productResponseSchema,
  portfolioCabinetWorksResponseSchema,
  sellerProfileResponseSchema,
} from '@bidplace/contracts';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

let database: IntegrationDatabaseContext;
let http: HttpTestApp;
let owner: HttpTestClient;
let workId: string;
let contentVersion: number;

beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  http = await createHttpTestApp(database.databaseUrl);
  const credentials = {
    email: 'uuid-owner@catalog.test',
    password: 'SyntheticUUIDPassword42',
  };
  const user = await database.prisma.user.create({
    data: {
      email: credentials.email,
      slug: 'uuid-owner',
      emailVerifiedAt: new Date(),
      passwordHash: await new PasswordHasherService().hash(
        credentials.password,
      ),
    },
  });
  await database.prisma.author.create({
    data: {
      userId: user.id,
      status: 'APPROVED',
      fullName: 'UUID owner',
      country: 'BY',
      bio: 'A maker',
      discipline: 'Ceramics',
      publishedAt: new Date(),
    },
  });
  owner = new HttpTestClient(http.baseUrl);
  expect((await owner.post('/auth/login', credentials)).status).toBe(201);
  const draft = await owner.post('/products', { title: 'Saved draft' });
  expect(draft.status).toBe(201);
  const { product } = productResponseSchema.parse(await draft.json());
  workId = product.id;
  contentVersion = product.contentVersion;
});

afterAll(async () => {
  try {
    await http?.close();
  } finally {
    await database?.cleanup();
  }
});

describe('UUID-backed HTTP parameters', () => {
  it.each([
    ['not-a-uuid', 400, 'bad_request'],
    ['00000000-0000-4000-8000-000000000000', 404, 'not_found'],
  ] as const)(
    'rejects %s at the correct HTTP boundary',
    async (id, status, code) => {
      const before = await database.prisma.work.findUniqueOrThrow({
        where: { id: workId },
      });
      // Valid body and real authenticated owner: otherwise validation/auth could mask bad ID handling.
      const requests = [
        () =>
          owner.patch(`/products/${id}`, {
            expectedVersion: contentVersion,
            title: 'Not saved',
          }),
        () =>
          owner.put(`/products/${id}/creation`, {
            expectedVersion: contentVersion,
            blocks: [{ type: 'HEADING', text: 'Not saved' }],
          }),
        () =>
          owner.post(`/products/${id}/submit`, {
            expectedVersion: contentVersion,
          }),
        () => owner.get(`/images/${id}`),
        () => owner.get(`/seller/products/${id}`),
        () =>
          owner.patch(`/author/works/${id}/images/order`, {
            expectedVersion: contentVersion,
            assetIds: [],
          }),
      ];
      for (const request of requests) {
        const response = await request();
        const body = await response.json();
        expect(
          response.status,
          `${response.url}: ${JSON.stringify(body)}`,
        ).toBe(status);
        expect(body, response.url).toMatchObject({ status, code });
      }
      expect(
        await database.prisma.work.findUniqueOrThrow({ where: { id: workId } }),
      ).toEqual(before);
      expect(
        await database.prisma.auditEvent.count({
          where: { targetType: 'WORK', targetId: workId },
        }),
      ).toBe(0);
    },
  );

  it('reads the real saved draft privately; rejects malformed writes and no longer exposes retired routes', async () => {
    const guest = new HttpTestClient(http.baseUrl);
    for (const route of [
      '/seller/profile',
      `/seller/products/${workId}`,
      '/author/cabinet/works',
    ]) {
      const response = await owner.get(route);
      expect(response.status, route).toBe(200);
      expect(response.headers.get('Cache-Control'), route).toBe(
        'private, no-store',
      );
      expect((await guest.get(route)).status, route).toBe(401);
      if (route === '/seller/profile')
        sellerProfileResponseSchema.parse(await response.json());
      else if (route === `/seller/products/${workId}`)
        expect(
          productResponseSchema.parse(await response.json()).product,
        ).toMatchObject({ id: workId, title: 'Saved draft', contentVersion });
      else
        expect(
          portfolioCabinetWorksResponseSchema
            .parse(await response.json())
            .works.map((work) => work.id),
        ).toEqual([workId]);
    }
    const before = await database.prisma.work.findUniqueOrThrow({
      where: { id: workId },
    });
    const malformed = await owner.patch(`/products/${workId}`, {
      title: 'No expectedVersion',
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ code: 'validation_error' });
    expect(
      await database.prisma.work.findUniqueOrThrow({ where: { id: workId } }),
    ).toEqual(before);
    expect((await owner.get(`/creation-steps/${workId}/image`)).status).toBe(
      404,
    );
    expect(
      (await owner.delete(`/author/application/achievements/${workId}`)).status,
    ).toBe(404);
  });
});
