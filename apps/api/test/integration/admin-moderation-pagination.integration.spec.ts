import { randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminModerationSummariesSchema,
  adminHistoryResponseSchema,
  adminSellerDetailSchema,
  adminProductDetailSchema,
} from '@bidplace/contracts';
import { lockTradeMutationGate } from '../../src/core/database';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from './http-test-app';

let database: IntegrationDatabaseContext;
let http: HttpTestApp;
let admin: HttpTestClient;
let regular: HttpTestClient;
let adminActor: { id: string; slug: string | null; email: string };
let passwordHash: string;
const password = 'Synthetic-admin-password-123!';
const time = new Date('2026-12-20T12:00:00Z');
async function account(role: 'USER' | 'ADMIN' = 'USER') {
  const key = randomUUID().replaceAll('-', '');
  return database.prisma.user.create({
    data: {
      email: `${key}@moderation-fixture.test`,
      slug: `u${key}`,
      role,
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  });
}
async function author(fullName: string) {
  const user = await account();
  return database.prisma.author.create({
    data: {
      userId: user.id,
      fullName,
      country: 'BY',
      bio: 'Synthetic biography',
      discipline: 'Ceramics',
      status: 'PENDING_REVIEW',
      updatedAt: time,
    },
  });
}
let nextIp = 1;
async function signIn(user: { email: string }) {
  const c = new HttpTestClient(
    http.baseUrl,
    'http://localhost:8081',
    `198.51.100.${nextIp++}`,
  );
  expect(
    (await c.post('/auth/login', { email: user.email, password })).status,
  ).toBe(201);
  return c;
}
beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  passwordHash = await hash(password);
  http = await createHttpTestApp(database.databaseUrl);
  adminActor = await account('ADMIN');
  admin = await signIn(adminActor);
  regular = await signIn(await account());
}, 60_000);
afterAll(async () => {
  await http?.close();
  await database?.cleanup();
});

describe('admin current-row moderation queue', () => {
  it('only serves admins, bounds the queue and searches wildcard characters literally with stable tied cursors', async () => {
    const first = await author('Queue % artist one');
    const second = await author('Queue % artist two');
    await author('Queue regular artist');
    const route = '/admin/seller-profiles/summary';
    expect((await new HttpTestClient(http.baseUrl).get(route)).status).toBe(
      401,
    );
    expect((await regular.get(route)).status).toBe(403);
    expect((await admin.get(`${route}?cursor=bad`)).status).toBe(400);
    expect((await admin.get(`${route}?limit=101`)).status).toBe(400);
    expect((await admin.get(`${route}?filter=ARCHIVED`)).status).toBe(400);
    const r = await admin.get(
      `${route}?limit=1&search=${encodeURIComponent('Queue %')}`,
    );
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('no-store');
    const page = adminModerationSummariesSchema.parse(await r.json());
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      label: expect.stringContaining('Queue %'),
      status: 'PENDING_REVIEW',
      contentVersion: 0,
      author: null,
      thumbnail: null,
    });
    expect(page.nextCursor).not.toBeNull();
    const r2 = await admin.get(
      `${route}?limit=1&search=${encodeURIComponent('Queue %')}&cursor=${encodeURIComponent(page.nextCursor!)}`,
    );
    const page2 = adminModerationSummariesSchema.parse(await r2.json());
    expect(new Set([...page.items, ...page2.items].map((it) => it.id))).toEqual(
      new Set([first.id, second.id]),
    );
    expect(page2.nextCursor).toBeNull();
    const reviewer = await account('ADMIN');
    const priorAdmin = await signIn(reviewer);
    await database.prisma.user.update({
      where: { id: reviewer.id },
      data: { role: 'USER' },
    });
    expect((await priorAdmin.get(route)).status).toBe(403);
  });
  it('rejects stale contentVersion and stores one current moderation reason and audit event', async () => {
    const a = await author('Stale review');
    const path = `/admin/seller-profiles/${a.id}`;
    const before = await admin.get(path);
    expect(before.status).toBe(200);
    const detail = adminSellerDetailSchema.parse(await before.json());
    expect(detail.entity.contentVersion).toBe(a.contentVersion);
    const returned = await admin.patch(`${path}/status`, {
      status: 'DRAFT',
      expectedVersion: a.contentVersion,
      reason: 'Please revise',
    });
    expect(returned.status).toBe(200);
    expect(
      (
        await admin.patch(`${path}/status`, {
          status: 'SUSPENDED',
          expectedVersion: a.contentVersion + 1,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await admin.patch(`${path}/status`, {
          status: 'DRAFT',
          expectedVersion: a.contentVersion + 1,
          reason: 'Repeated review',
        })
      ).status,
    ).toBe(409);
    await database.prisma.author.update({
      where: { id: a.id },
      data: {
        status: 'PENDING_REVIEW',
        fullName: 'New version',
        contentVersion: { increment: 1 },
      },
    });
    const stale = await admin.patch(`${path}/status`, {
      status: 'APPROVED',
      expectedVersion: a.contentVersion,
    });
    expect(stale.status).toBe(409);
    const current = await database.prisma.author.findUniqueOrThrow({
      where: { id: a.id },
    });
    expect(current).toMatchObject({
      status: 'PENDING_REVIEW',
      fullName: 'New version',
      contentVersion: a.contentVersion + 2,
    });
    expect(
      await database.prisma.auditEvent.count({
        where: { targetType: 'AUTHOR', targetId: a.id },
      }),
    ).toBe(1);
    const history = adminHistoryResponseSchema.parse(
      await (await admin.get(`${path}/history`)).json(),
    );
    expect(history.events).toEqual([
      expect.objectContaining({
        action: 'AUTHOR_REVIEW',
        actorUserId: adminActor.id,
        actor: { slug: adminActor.slug },
        reason: 'Please revise',
        oldStatus: 'PENDING_REVIEW',
        newStatus: 'DRAFT',
      }),
    ]);
    expect(history.events[0]!.actor).toEqual({ slug: adminActor.slug });
    expect(JSON.stringify(history)).not.toContain(adminActor.email);
  });
  it.each([
    ['AUTHOR', 'demoted'],
    ['AUTHOR', 'banned'],
    ['WORK', 'demoted'],
    ['WORK', 'banned'],
  ] as const)(
    'rejects queued %s review after its admin is %s',
    async (resource, change) => {
      const reviewer = await account('ADMIN');
      const client = await signIn(reviewer);
      const a = await author('Pending queued review');
      const work =
        resource === 'WORK'
          ? await database.prisma.work.create({
              data: {
                authorId: a.id,
                publicId: randomUUID().replaceAll('-', '').slice(0, 11),
                title: 'Queued review',
                status: 'PENDING_REVIEW',
              },
            })
          : null;
      const record = work ?? a;
      let release!: () => void;
      let acquired!: (pid: number) => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const ready = new Promise<number>((resolve) => {
        acquired = resolve;
      });
      const holder = database.prisma.$transaction(async (tx) => {
        await lockTradeMutationGate(tx);
        const [row] = await tx.$queryRaw<
          { pid: number }[]
        >`SELECT pg_backend_pid() AS pid`;
        acquired(row!.pid);
        await held;
        await tx.user.update({
          where: { id: reviewer.id },
          data:
            change === 'demoted'
              ? { role: 'USER' }
              : { status: 'BANNED', sessionVersion: { increment: 1 } },
        });
      });
      const pid = await Promise.race([
        ready,
        holder.then(() => {
          throw new Error('Gate released unexpectedly');
        }),
      ]);
      const path = `/admin/${work ? 'products' : 'seller-profiles'}/${record.id}/status`;
      const pending = client.patch(path, {
        status: work ? 'ARCHIVED' : 'SUSPENDED',
        expectedVersion: record.contentVersion,
        reason: 'Safety review',
      });
      try {
        await expect
          .poll(
            async () =>
              (
                await database.prisma.$queryRaw<{ waiting: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM pg_locks
            WHERE locktype='advisory' AND NOT granted
              AND ${pid} = ANY(pg_blocking_pids(pg_locks.pid))) AS waiting
        `
              )[0]?.waiting,
            { timeout: 5000 },
          )
          .toBe(true);
      } finally {
        release();
        try {
          await holder;
        } finally {
          await pending;
        }
      }
      expect((await pending).status).toBe(403);
      expect(
        work
          ? await database.prisma.work.findUniqueOrThrow({
              where: { id: record.id },
            })
          : await database.prisma.author.findUniqueOrThrow({
              where: { id: record.id },
            }),
      ).toMatchObject({
        status: 'PENDING_REVIEW',
        contentVersion: record.contentVersion,
      });
      expect(
        await database.prisma.auditEvent.count({
          where: { targetType: resource, targetId: record.id },
        }),
      ).toBe(0);
    },
  );
  it('allows two active admins to review different authors with their own single audit', async () => {
    const reviewers = await Promise.all([account('ADMIN'), account('ADMIN')]);
    const clients = await Promise.all(reviewers.map(signIn));
    const authors = await Promise.all([
      author('Review one'),
      author('Review two'),
    ]);
    const responses = await Promise.all(
      authors.map((a, index) =>
        clients[index]!.patch(`/admin/seller-profiles/${a.id}/status`, {
          status: 'DRAFT',
          expectedVersion: a.contentVersion,
          reason: 'Review reason',
        }),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    for (const [index, a] of authors.entries()) {
      expect(
        await database.prisma.author.findUniqueOrThrow({ where: { id: a.id } }),
      ).toMatchObject({
        status: 'DRAFT',
        contentVersion: a.contentVersion + 1,
      });
      expect(
        await database.prisma.auditEvent.findMany({
          where: { targetType: 'AUTHOR', targetId: a.id },
        }),
      ).toEqual([
        expect.objectContaining({
          actorUserId: reviewers[index]!.id,
          oldStatus: 'PENDING_REVIEW',
          newStatus: 'DRAFT',
          reason: 'Review reason',
        }),
      ]);
    }
  });
  it('refuses approval without required ready media and preserves the pending row and audit', async () => {
    const a = await author('Missing media');
    const refused = await admin.patch(`/admin/seller-profiles/${a.id}/status`, {
      status: 'APPROVED',
      expectedVersion: a.contentVersion,
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      message: 'Required images must be ready',
    });
    expect(
      await database.prisma.author.findUniqueOrThrow({ where: { id: a.id } }),
    ).toMatchObject({
      status: 'PENDING_REVIEW',
      contentVersion: a.contentVersion,
    });
    expect(
      await database.prisma.auditEvent.count({
        where: { targetType: 'AUTHOR', targetId: a.id },
      }),
    ).toBe(0);
  });
  it('approves current ready media, schedules publication rather than serving private bytes, and never exposes storage keys', async () => {
    const a = await author('Ready media');
    const asset = await database.prisma.mediaAsset.create({
      data: { authorId: a.id, kind: 'AVATAR', state: 'READY', generation: 0 },
    });
    for (const variant of ['SOURCE', 'PREVIEW'] as const)
      await database.prisma.mediaObject.create({
        data: {
          assetId: asset.id,
          variant,
          tier: 'PRIVATE',
          pipelineVersion: 'p2',
          objectKey: `private/${asset.id}/${variant}`,
          mimeType: 'image/webp',
          byteLength: 3,
          sha256: 'a'.repeat(64),
          width: 1,
          height: 1,
          state: 'READY',
        },
      });
    const path = `/admin/seller-profiles/${a.id}`;
    const r = await admin.get(path);
    expect(r.status).toBe(200);
    const detail = adminSellerDetailSchema.parse(await r.json());
    expect(detail.entity.avatar).toMatchObject({
      id: asset.id,
      previewUrl: `/api/images/${asset.id}`,
    });
    expect(JSON.stringify(detail)).not.toContain(`private/${asset.id}`);
    const approved = await admin.patch(`${path}/status`, {
      status: 'APPROVED',
      expectedVersion: a.contentVersion,
    });
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({
      status: 'APPROVED',
      publicationReady: false,
      contentVersion: a.contentVersion + 1,
    });
    expect(
      await database.prisma.mediaJob.count({
        where: { action: 'PUBLISH', object: { assetId: asset.id } },
      }),
    ).toBe(1);
  });
  it('uses the work queue and does not register obsolete moderation or commerce routes', async () => {
    const a = await author('Work author');
    const category = await database.prisma.category.findFirstOrThrow();
    const work = await database.prisma.work.create({
      data: {
        authorId: a.id,
        categoryId: category.id,
        publicId: randomUUID().replaceAll('-', '').slice(0, 11),
        title: 'Work inquiry',
        status: 'PENDING_REVIEW',
      },
    });
    const owner = await database.prisma.user.findUniqueOrThrow({
      where: { id: a.userId },
    });
    const detailResponse = await admin.get(`/admin/products/${work.id}`);
    expect(detailResponse.status).toBe(200);
    expect(detailResponse.headers.get('cache-control')).toBe(
      'private, no-store',
    );
    const detail = await detailResponse.json();
    expect(detail).toMatchObject({
      author: { id: a.id, fullName: a.fullName, slug: owner.slug },
      category: { id: category.id, name: category.name },
    });
    const parsedDetail = adminProductDetailSchema.parse(detail);
    expect(parsedDetail.entity.id).toBe(work.id);
    expect(Object.keys(parsedDetail.author).sort()).toEqual([
      'fullName',
      'id',
      'slug',
    ]);
    expect(JSON.stringify(detail)).not.toContain(owner.email);
    expect((await regular.get(`/admin/products/${work.id}`)).status).toBe(403);
    const partial = await database.prisma.work.create({
      data: {
        authorId: a.id,
        publicId: randomUUID().replaceAll('-', '').slice(0, 11),
      },
    });
    const partialResponse = await admin.get(`/admin/products/${partial.id}`);
    expect(partialResponse.status).toBe(200);
    expect(await partialResponse.json()).toMatchObject({
      category: null,
      author: { id: a.id },
    });
    const r = await admin.get('/admin/products/summary?search=Work%20inquiry');
    expect(r.status).toBe(200);
    expect(adminModerationSummariesSchema.parse(await r.json()).items).toEqual([
      expect.objectContaining({
        id: work.id,
        author: expect.objectContaining({ id: a.id }),
      }),
    ]);
    expect(
      (
        await admin.patch(`/admin/products/${work.id}/status`, {
          status: 'DRAFT',
          reason: 'Revise',
          expectedVersion: work.contentVersion,
        })
      ).status,
    ).toBe(200);
    await database.prisma.auditEvent.create({
      data: {
        targetType: 'WORK',
        targetId: work.id,
        action: 'SYSTEM_CHECK',
        actorUserId: null,
      },
    });
    const workHistory = adminHistoryResponseSchema.parse(
      await (await admin.get(`/admin/products/${work.id}/history`)).json(),
    );
    expect(
      workHistory.events.find((event) => event.action === 'SYSTEM_CHECK'),
    ).toMatchObject({ actorUserId: null, actor: null });
    expect((await admin.get('/admin/analytics/overview')).status).toBe(404);
    expect(
      (await admin.post('/admin/categories', { name: 'Not allowed' })).status,
    ).toBe(404);
    expect((await admin.get('/admin/seller-profiles')).status).toBe(404);
  });
});
