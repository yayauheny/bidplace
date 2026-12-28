import { createHash, randomUUID } from 'node:crypto';
import { hash } from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminUserStatusResponseSchema,
  adminUsersLookupResponseSchema,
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
let adminClient: HttpTestClient;
let adminId: string;
let passwordHash: string;
const password = 'Synthetic-password-123!';
async function createUser(role: 'USER' | 'ADMIN' = 'USER') {
  const key = randomUUID().replaceAll('-', '');
  return database.prisma.user.create({
    data: {
      email: `${key}@admin-fixture.test`,
      slug: `u${key}`,
      role,
      passwordHash,
      emailVerifiedAt: new Date(),
      displayName: 'Synthetic account',
      contactPhone: '+375291234567',
    },
  });
}
let nextIp = 1;
function client() {
  return new HttpTestClient(
    http.baseUrl,
    'http://localhost:8081',
    `192.0.2.${nextIp++}`,
  );
}
async function login(user: { email: string }) {
  const c = client();
  expect(
    (await c.post('/auth/login', { email: user.email, password })).status,
  ).toBe(201);
  return c;
}
async function challenge(user: { id: string; email: string }) {
  return database.prisma.authChallenge.create({
    data: {
      purpose: 'LOGIN_EMAIL',
      userId: user.id,
      email: user.email,
      flowBindingHash: createHash('sha256').update(randomUUID()).digest('hex'),
      proofHash: createHash('sha256').update(randomUUID()).digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
}

beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  passwordHash = await hash(password);
  http = await createHttpTestApp(database.databaseUrl);
  const admin = await createUser('ADMIN');
  adminId = admin.id;
  adminClient = await login(admin);
}, 60_000);
afterAll(async () => {
  await http?.close();
  await database?.cleanup();
});

describe('real admin account controls', () => {
  it('requires an active admin, exact email lookup and no-store without leaking private contact/password', async () => {
    const user = await createUser();
    const ordinary = await login(user);
    expect(
      (
        await client().get(
          `/admin/users?email=${encodeURIComponent(user.email)}`,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await ordinary.get(
          `/admin/users?email=${encodeURIComponent(user.email)}`,
        )
      ).status,
    ).toBe(403);
    const response = await adminClient.get(
      `/admin/users?email=${encodeURIComponent(user.email.toUpperCase())}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const body = adminUsersLookupResponseSchema.parse(await response.json());
    expect(body.users).toEqual([
      expect.objectContaining({
        id: user.id,
        email: user.email,
        status: 'active',
        tradeBlockedAt: null,
        tradeBlockReason: null,
      }),
    ]);
    expect(JSON.stringify(body)).not.toContain(user.passwordHash!);
    expect(JSON.stringify(body)).not.toContain(user.contactPhone!);
    expect(
      (await adminClient.get('/admin/users?email=absent@example.test')).status,
    ).toBe(200);
  });

  it('applies and releases a manual hold only once, without revoking sessions', async () => {
    const user = await createUser();
    const ordinary = await login(user);
    const proof = await challenge(user);
    const path = `/admin/users/${user.id}/trade-block`;
    const first = await adminClient.patch(path, {
      blocked: true,
      reason: 'Manual review',
    });
    expect(first.status).toBe(200);
    const blocked = adminUserStatusResponseSchema.parse(await first.json());
    expect(blocked).toMatchObject({
      status: 'active',
      tradeBlockReason: 'Manual review',
    });
    expect(blocked.tradeBlockedAt).not.toBeNull();
    expect(
      (
        await adminClient.patch(path, {
          blocked: true,
          reason: 'Manual review',
        })
      ).status,
    ).toBe(200);
    expect(
      await database.prisma.auditEvent.count({
        where: { targetId: user.id, action: 'TRADE_BLOCKED' },
      }),
    ).toBe(1);
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .sessionVersion,
    ).toBe(user.sessionVersion);
    expect(
      await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
    ).toMatchObject({
      status: 'ACTIVE',
      tradeBlockedAt: expect.any(Date),
      tradeBlockReason: 'Manual review',
    });
    expect(
      (
        await database.prisma.authChallenge.findUniqueOrThrow({
          where: { id: proof.id },
        })
      ).consumedAt,
    ).toBeNull();
    expect((await ordinary.get('/auth/me')).status).toBe(200);
    const release = await adminClient.patch(path, {
      blocked: false,
      reason: 'Reviewed',
    });
    expect(
      adminUserStatusResponseSchema.parse(await release.json()),
    ).toMatchObject({ tradeBlockedAt: null, tradeBlockReason: null });
    expect(
      (await adminClient.patch(path, { blocked: false, reason: 'Reviewed' }))
        .status,
    ).toBe(200);
    expect(
      await database.prisma.auditEvent.count({
        where: { targetId: user.id, action: 'TRADE_UNBLOCKED' },
      }),
    ).toBe(1);
  });

  it('revokes sessions and outstanding account proofs exactly once even after retry', async () => {
    const user = await createUser();
    const ordinary = await login(user);
    const proof = await challenge(user);
    const path = `/admin/users/${user.id}/revoke-sessions`;
    const body = { reason: 'Incident', idempotencyKey: randomUUID() };
    expect((await adminClient.post(path, body)).status).toBe(200);
    expect((await adminClient.post(path, body)).status).toBe(200);
    expect(
      (await adminClient.post(path, { ...body, reason: 'Changed reason' }))
        .status,
    ).toBe(409);
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .sessionVersion,
    ).toBe(user.sessionVersion + 1);
    expect(
      (
        await database.prisma.authChallenge.findUniqueOrThrow({
          where: { id: proof.id },
        })
      ).consumedAt,
    ).not.toBeNull();
    expect(
      await database.prisma.auditEvent.count({
        where: { targetId: user.id, action: 'SESSIONS_REVOKED' },
      }),
    ).toBe(1);
    expect((await ordinary.get('/auth/me')).status).toBe(401);
    expect(
      (
        await adminClient.post(`/admin/users/${adminId}/revoke-sessions`, {
          ...body,
          idempotencyKey: randomUUID(),
        })
      ).status,
    ).toBe(403);
  });

  it('refuses emergency mutations on another admin without changing their role, status, proofs or session', async () => {
    const target = await createUser('ADMIN');
    const proof = await challenge(target);
    const path = `/admin/users/${target.id}`;
    for (const response of [
      await adminClient.patch(`${path}/status`, {
        status: 'banned',
        reason: 'Wrong target',
      }),
      await adminClient.patch(`${path}/trade-block`, {
        blocked: true,
        reason: 'Wrong target',
      }),
      await adminClient.post(`${path}/revoke-sessions`, {
        reason: 'Wrong target',
        idempotencyKey: randomUUID(),
      }),
    ])
      expect(response.status).toBe(403);
    expect(
      await database.prisma.user.findUniqueOrThrow({
        where: { id: target.id },
      }),
    ).toMatchObject({
      role: 'ADMIN',
      status: 'ACTIVE',
      sessionVersion: target.sessionVersion,
      tradeBlockedAt: null,
    });
    expect(
      (
        await database.prisma.authChallenge.findUniqueOrThrow({
          where: { id: proof.id },
        })
      ).consumedAt,
    ).toBeNull();
    expect(
      await database.prisma.auditEvent.count({
        where: { targetId: target.id },
      }),
    ).toBe(0);
  });
  it('bans even with open trade facts, suspends the author, schedules exact revokes, and never auto restores on unban', async () => {
    const user = await createUser();
    const ordinary = await login(user);
    const proof = await challenge(user);
    const author = await database.prisma.author.create({
      data: {
        userId: user.id,
        status: 'APPROVED',
        fullName: 'Synthetic author',
        country: 'BY',
        bio: 'Synthetic biography',
        discipline: 'Ceramics',
        publishedAt: new Date(),
      },
    });
    const category = await database.prisma.category.findFirstOrThrow();
    const work = await database.prisma.work.create({
      data: {
        authorId: author.id,
        categoryId: category.id,
        publicId: randomUUID().replaceAll('-', '').slice(0, 11),
        title: 'Synthetic work',
        status: 'APPROVED',
        publishedAt: new Date(),
      },
    });
    const asset = await database.prisma.mediaAsset.create({
      data: {
        authorId: author.id,
        workId: work.id,
        kind: 'WORK_PHOTO',
        state: 'READY',
        position: 0,
        generation: 1,
      },
    });
    const checksum = 'a'.repeat(64);
    const publicObject = await database.prisma.mediaObject.create({
      data: {
        assetId: asset.id,
        tier: 'PUBLIC',
        variant: 'PREVIEW',
        pipelineVersion: 'p2',
        publicationGeneration: 1,
        objectKey: `assets/${asset.id}/g1/p2/preview.webp`,
        publicUrl: `https://media.example.test/assets/${asset.id}/g1/p2/preview.webp`,
        state: 'READY',
        mimeType: 'image/webp',
        byteLength: 1,
        width: 1,
        height: 1,
        sha256: checksum,
      },
    });
    const privateObject = await database.prisma.mediaObject.create({
      data: {
        assetId: asset.id,
        tier: 'PRIVATE',
        variant: 'PREVIEW',
        pipelineVersion: 'p2',
        objectKey: `private/${asset.id}/preview.webp`,
        state: 'READY',
        mimeType: 'image/webp',
        byteLength: 1,
        width: 1,
        height: 1,
        sha256: checksum,
      },
    });
    const avatar = await database.prisma.mediaAsset.create({
      data: {
        authorId: author.id,
        kind: 'AVATAR',
        state: 'READY',
        generation: 1,
      },
    });
    for (const [assetId, variant] of [
      [avatar.id, 'PREVIEW'],
      [asset.id, 'FULL'],
    ] as const)
      await database.prisma.mediaObject.create({
        data: {
          assetId,
          tier: 'PUBLIC',
          variant,
          pipelineVersion: 'p2',
          publicationGeneration: 1,
          objectKey: `assets/${assetId}/g1/p2/${variant.toLowerCase()}.webp`,
          publicUrl: `https://media.example.test/assets/${assetId}/g1/p2/${variant.toLowerCase()}.webp`,
          state: 'READY',
          mimeType: 'image/webp',
          byteLength: 1,
          width: 1,
          height: 1,
          sha256: checksum,
        },
      });
    const guest = client();
    expect((await guest.get(`/authors/${user.slug}`)).status).toBe(200);
    expect((await guest.get(`/works/${work.publicId}`)).status).toBe(200);
    const listing = await database.prisma.listing.create({
      data: {
        workId: work.id,
        type: 'FIXED',
        status: 'LIVE',
        currency: 'BYN',
        priceMinor: 1000,
        startsAt: new Date(),
      },
    });
    await adminClient.patch(`/admin/users/${user.id}/trade-block`, {
      blocked: true,
      reason: 'Review',
    });
    const path = `/admin/users/${user.id}/status`;
    expect(
      (await adminClient.patch(path, { status: 'banned', reason: 'Abuse' }))
        .status,
    ).toBe(200);
    expect(
      (await adminClient.patch(path, { status: 'banned', reason: 'Abuse' }))
        .status,
    ).toBe(200);
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .status,
    ).toBe('BANNED');
    expect(
      await database.prisma.author.findUniqueOrThrow({
        where: { id: author.id },
      }),
    ).toMatchObject({
      status: 'SUSPENDED',
      contentVersion: author.contentVersion + 1,
    });
    expect(
      (
        await database.prisma.mediaAsset.findUniqueOrThrow({
          where: { id: asset.id },
        })
      ).generation,
    ).toBe(2);
    expect(
      (
        await database.prisma.mediaObject.findUniqueOrThrow({
          where: { id: publicObject.id },
        })
      ).state,
    ).toBe('DELETE_PENDING');
    expect(
      (
        await database.prisma.mediaObject.findUniqueOrThrow({
          where: { id: privateObject.id },
        })
      ).state,
    ).toBe('READY');
    expect(
      await database.prisma.mediaJob.count({
        where: { objectId: publicObject.id, action: 'REVOKE' },
      }),
    ).toBe(1);
    expect(
      (
        await database.prisma.listing.findUniqueOrThrow({
          where: { id: listing.id },
        })
      ).status,
    ).toBe('LIVE');
    expect(
      await database.prisma.auditEvent.count({
        where: { targetId: user.id, action: 'COMMERCE_REVIEW_REQUIRED' },
      }),
    ).toBe(1);
    expect((await guest.get(`/authors/${user.slug}`)).status).toBe(404);
    expect((await guest.get(`/works/${work.publicId}`)).status).toBe(404);
    expect(
      (await guest.get(`/images/${asset.id}?variant=PREVIEW&generation=1`))
        .status,
    ).toBe(404);
    expect((await guest.get(`/works/${work.publicId}/lot`)).status).toBe(404);
    expect(
      (
        await database.prisma.authChallenge.findUniqueOrThrow({
          where: { id: proof.id },
        })
      ).consumedAt,
    ).not.toBeNull();
    expect((await ordinary.get('/auth/me')).status).toBe(401);
    expect(
      (
        await adminClient.patch(path, {
          status: 'active',
          reason: 'Lift account ban',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await database.prisma.author.findUniqueOrThrow({
          where: { id: author.id },
        })
      ).status,
    ).toBe('SUSPENDED');
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .tradeBlockedAt,
    ).not.toBeNull();
    expect((await guest.get(`/authors/${user.slug}`)).status).toBe(404);
    expect((await ordinary.get('/auth/me')).status).toBe(401);
  });

  it.each(['hold', 'ban', 'revoke'] as const)(
    'rechecks a queued admin before %s after the shared gate',
    async (action) => {
      const admin = await createUser('ADMIN');
      const c = await login(admin);
      const target = await createUser();
      const proof = await challenge(target);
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
          where: { id: admin.id },
          data: { sessionVersion: { increment: 1 } },
        });
      });
      const pid = await Promise.race([
        ready,
        holder.then(() => {
          throw new Error('Gate released unexpectedly');
        }),
      ]);
      const path = `/admin/users/${target.id}`;
      const reason = 'Stale actor';
      const pending =
        action === 'hold'
          ? c.patch(`${path}/trade-block`, { blocked: true, reason })
          : action === 'ban'
            ? c.patch(`${path}/status`, { status: 'banned', reason })
            : c.post(`${path}/revoke-sessions`, {
                reason,
                idempotencyKey: randomUUID(),
              });
      try {
        await expect
          .poll(
            async () =>
              (
                await database.prisma.$queryRaw<
                  { waiting: boolean }[]
                >`SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted AND ${pid} = ANY(pg_blocking_pids(pg_locks.pid))) AS waiting`
              )[0]?.waiting,
            { timeout: 2000 },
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
        await database.prisma.user.findUniqueOrThrow({
          where: { id: target.id },
        }),
      ).toMatchObject({
        status: 'ACTIVE',
        sessionVersion: target.sessionVersion,
        tradeBlockedAt: null,
      });
      expect(
        (
          await database.prisma.authChallenge.findUniqueOrThrow({
            where: { id: proof.id },
          })
        ).consumedAt,
      ).toBeNull();
      expect(
        await database.prisma.auditEvent.count({
          where: { targetId: target.id },
        }),
      ).toBe(0);
    },
  );
});
