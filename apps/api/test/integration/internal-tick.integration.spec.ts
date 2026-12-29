import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TickService } from '../../src/core/tick/tick.service';
import { createHttpTestApp, type HttpTestApp } from './http-test-app';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

const secret = 'synthetic-internal-tick-test-key-32';
let database: IntegrationDatabaseContext;
let http: HttpTestApp;
let tick: TickService;
const tickResponseSchema = z.object({
  skipped: z.boolean(),
  completed: z.boolean(),
  jobs: z.array(
    z.object({
      name: z.string(),
      processed: z.number(),
      failed: z.boolean(),
      revocationHealth: z
        .object({
          pending: z.number(),
          overdue: z.number(),
          oldestAgeMs: z.number().nullable(),
        })
        .optional(),
    }),
  ),
});
beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  http = await createHttpTestApp(database.databaseUrl, undefined, {
    env: { INTERNAL_TICK_SECRET: secret },
  });
  tick = http.app.get(TickService, { strict: false });
  // Drive the real private tick route; don't race its production timer.
  tick.onModuleDestroy();
});
afterAll(async () => {
  await http?.close();
  await database?.cleanup();
});
function request(
  path = '/api/internal/tick',
  header?: string,
  method = 'POST',
) {
  return fetch(`${http.baseUrl}${path}`, {
    method,
    headers: header ? { 'X-Internal-Tick': header } : {},
  });
}
describe('private tick HTTP and database boundary', () => {
  it.each([undefined, 'wrong', 'x'.repeat(secret.length)])(
    'conceals the endpoint with a missing or wrong secret (%s)',
    async (header) => {
      expect((await request('/api/internal/tick', header)).status).toBe(404);
    },
  );
  it('accepts repeated private calls without a session, origin, marker or rate limit', async () => {
    expect(await tick.lastSucceededAt()).toBeNull();
    const first = await request('/api/internal/tick', secret);
    expect(first.status).toBe(200);
    const body = tickResponseSchema.parse(await first.json());
    expect(body.skipped).toBe(false);
    expect(body.completed).toBe(true);
    expect(body.jobs).toHaveLength(5);
    expect(body.jobs).toEqual(
      expect.arrayContaining([
        { name: 'commerce.settle', processed: 0, failed: false },
        { name: 'antifraud-cleanup', processed: 0, failed: false },
        { name: 'auth-challenge-cleanup', processed: 0, failed: false },
        { name: 'session-cleanup', processed: 0, failed: false },
        {
          name: 'media',
          processed: 0,
          failed: false,
          revocationHealth: { pending: 0, overdue: 0, oldestAgeMs: null },
        },
      ]),
    );
    const at = await tick.lastSucceededAt();
    expect(at).toBeInstanceOf(Date);
    const [dbNow] = await database.prisma.$queryRaw<
      { at: Date }[]
    >`SELECT now() AS at`;
    expect(Math.abs(dbNow!.at.getTime() - at!.getTime())).toBeLessThan(5_000);
    const responses = await Promise.all(
      Array.from({ length: 35 }, () => request('/api/internal/tick', secret)),
    );
    expect(responses.every((response) => response.status === 200)).toBe(true);
    const bodies = await Promise.all(
      responses.map(async (response) =>
        tickResponseSchema.parse(await response.json()),
      ),
    );
    expect(
      bodies.every((body) =>
        body.skipped
          ? !body.completed && body.jobs.length === 0
          : body.completed && body.jobs.every((job) => !job.failed),
      ),
    ).toBe(true);
    const restarted = new TickService(database.prisma as never, {
      now: () => new Date(),
    });
    expect(await restarted.lastSucceededAt()).toEqual(
      await tick.lastSucceededAt(),
    );
  });
  it.each([
    ['/api/internal/tick', 'PUT'],
    ['/api/internal/tick/', 'POST'],
    ['/api/internal/tick/other', 'POST'],
    ['/api/auth/login', 'POST'],
  ])('retains CSRF protection for %s %s', async (path, method) => {
    expect((await request(path, secret, method)).status).toBe(403);
  });
  it('prunes only a bounded batch of expired sessions through the real private tick', async () => {
    const expired = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const active = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await database.prisma.authSession.createMany({
      data: [
        ...Array.from({ length: 1002 }, (_, index) => ({
          sid: `prune-test-${index}`,
          expire: index === 0 ? new Date(expired.getTime() - 3600000) : expired,
          sess: { synthetic: true },
        })),
        {
          sid: 'prune-test-active',
          expire: active,
          sess: { synthetic: 'active' },
        },
      ],
    });
    // One session row is still being touched by another transaction. It is the
    // oldest expired row, so a blocking cleanup would wait instead of completing.
    let entered!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holder = database.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT sid FROM auth_sessions WHERE sid = 'prune-test-0' FOR UPDATE`;
        entered();
        await released;
      },
      { timeout: 15000 },
    );
    try {
      await Promise.race([
        locked,
        holder.then(() => {
          throw new Error('test session lock did not enter');
        }),
      ]);
      const response = await fetch(`${http.baseUrl}/api/internal/tick`, {
        method: 'POST',
        headers: { 'X-Internal-Tick': secret },
        signal: AbortSignal.timeout(3000),
      });
      const first = tickResponseSchema.parse(await response.json());
      expect(
        first.jobs.find((job) => job.name === 'session-cleanup'),
      ).toMatchObject({ processed: 1000, failed: false });
      expect(first.completed).toBe(true);
      expect(
        await database.prisma.authSession.findUnique({
          where: { sid: 'prune-test-0' },
        }),
      ).not.toBeNull();
      expect(
        await database.prisma.authSession.count({
          where: { sid: { startsWith: 'prune-test-' }, expire: { lt: active } },
        }),
      ).toBe(2);
    } finally {
      release();
      await holder;
    }
    const second = tickResponseSchema.parse(
      await (await request('/api/internal/tick', secret)).json(),
    );
    expect(
      second.jobs.find((job) => job.name === 'session-cleanup'),
    ).toMatchObject({ processed: 2, failed: false });
    expect(
      await database.prisma.authSession.findMany({
        where: { sid: { startsWith: 'prune-test-' } },
      }),
    ).toEqual([
      {
        sid: 'prune-test-active',
        expire: active,
        sess: { synthetic: 'active' },
      },
    ]);
  });
  it('reports overdue public revocation during backoff, preserves heartbeat, and recovers after the actual retry', async () => {
    const user = await database.prisma.user.create({
      data: { email: 'tick-media-owner@example.test' },
    });
    const author = await database.prisma.author.create({
      data: { userId: user.id },
    });
    const revoked = await database.prisma.mediaAsset.create({
      data: {
        authorId: author.id,
        kind: 'AVATAR',
        state: 'RETIRED',
        generation: 2,
      },
    });
    const now = Date.now();
    const old = new Date(now - 6 * 60 * 1000);
    const retryLater = new Date(now + 60 * 60 * 1000);
    const imageMetadata = {
      variant: 'PREVIEW' as const,
      pipelineVersion: 'p2',
      mimeType: 'image/webp',
      byteLength: 1,
      sha256: 'a'.repeat(64),
      width: 1,
      height: 1,
    };
    const object = await database.prisma.mediaObject.create({
      data: {
        ...imageMetadata,
        assetId: revoked.id,
        objectKey: `assets/${revoked.id}/g1/p2/preview.webp`,
        tier: 'PUBLIC',
        state: 'DELETE_PENDING',
        publicationGeneration: 1,
      },
    });
    const revoke = await database.prisma.mediaJob.create({
      data: {
        objectId: object.id,
        action: 'REVOKE',
        generation: 1,
        dedupeKey: 'tick-revoke-fixture',
        state: 'FAILED',
        attemptCount: 2,
        nextAttemptAt: retryLater,
        createdAt: old,
        errorCode: 'MEDIA_IO_FAILED',
      },
    });
    const staging = await database.prisma.mediaAsset.create({
      data: { authorId: author.id, kind: 'AVATAR', state: 'STAGING' },
    });
    const prepare = await database.prisma.mediaObject.create({
      data: {
        ...imageMetadata,
        assetId: staging.id,
        objectKey: `assets/${staging.id}/p2/preview.webp`,
        tier: 'PRIVATE',
        state: 'PLANNED',
      },
    });
    await database.prisma.mediaJob.create({
      data: {
        objectId: prepare.id,
        action: 'PREPARE',
        generation: 0,
        dedupeKey: 'tick-prepare-fixture',
        state: 'FAILED',
        attemptCount: 2,
        nextAttemptAt: retryLater,
        createdAt: old,
        errorCode: 'MEDIA_IO_FAILED',
      },
    });
    const before = await tick.lastSucceededAt();
    const failure = tickResponseSchema.parse(
      await (await request('/api/internal/tick', secret)).json(),
    );
    expect(failure.completed).toBe(false);
    expect(failure.jobs.find((job) => job.name === 'media')).toMatchObject({
      failed: true,
      revocationHealth: { pending: 1, overdue: 1 },
    });
    expect(
      failure.jobs.find((job) => job.name === 'media')?.revocationHealth
        ?.oldestAgeMs,
    ).toBeGreaterThanOrEqual(360000);
    expect(await tick.lastSucceededAt()).toEqual(before);
    await database.prisma.mediaJob.update({
      where: { id: revoke.id },
      data: { nextAttemptAt: new Date(0) },
    });
    const recovery = tickResponseSchema.parse(
      await (await request('/api/internal/tick', secret)).json(),
    );
    expect(recovery.completed).toBe(true);
    expect(recovery.jobs.find((job) => job.name === 'media')).toMatchObject({
      processed: 1,
      failed: false,
      revocationHealth: { pending: 0, overdue: 0, oldestAgeMs: null },
    });
    expect(
      await database.prisma.mediaJob.findUnique({ where: { id: revoke.id } }),
    ).toMatchObject({ state: 'DONE' });
    expect(
      await database.prisma.mediaObject.findUnique({
        where: { id: object.id },
      }),
    ).toMatchObject({ state: 'DELETED' });
    expect((await tick.lastSucceededAt())?.getTime()).toBeGreaterThanOrEqual(
      before!.getTime(),
    );
  });
  it('stores database execution time instead of the supplied job date and preserves it after failure', async () => {
    await tick.run(new Date('2000-01-01'));
    const before = await tick.lastSucceededAt();
    expect(before!.getUTCFullYear()).toBeGreaterThan(2020);
    tick.register({
      name: 'broken',
      run: async () => {
        throw new Error('synthetic failure');
      },
    });
    const result = await request('/api/internal/tick', secret);
    expect(result.status).toBe(200);
    const body = tickResponseSchema.parse(await result.json());
    expect(body.skipped).toBe(false);
    expect(body.completed).toBe(false);
    expect(body.jobs).toHaveLength(6);
    expect(body.jobs).toEqual(
      expect.arrayContaining([
        { name: 'commerce.settle', processed: 0, failed: false },
        { name: 'antifraud-cleanup', processed: 0, failed: false },
        { name: 'auth-challenge-cleanup', processed: 0, failed: false },
        { name: 'session-cleanup', processed: 0, failed: false },
        {
          name: 'media',
          processed: 0,
          failed: false,
          revocationHealth: { pending: 0, overdue: 0, oldestAgeMs: null },
        },
        { name: 'broken', processed: 0, failed: true },
      ]),
    );
    expect(await tick.lastSucceededAt()).toEqual(before);
  });
});
