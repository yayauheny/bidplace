import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimitService, RateLimitCleanupService } from '../../src/antifraud';
import { PrismaService } from '../../src/core/database';
import { TickService } from '../../src/core/tick/tick.service';
import { SystemClock } from '../../src/core/time';
import { createIntegrationDatabaseContext, type IntegrationDatabaseContext } from './test-database';

let database: IntegrationDatabaseContext;
let first: RateLimitService;
let second: RateLimitService;
let another: PrismaService;
let cleanup: RateLimitCleanupService;
beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  process.env.DATABASE_URL = database.databaseUrl;
  another = new PrismaService();
  first = new RateLimitService(database.prisma as PrismaService);
  second = new RateLimitService(another);
  cleanup = new RateLimitCleanupService(another, new TickService(another, new SystemClock()));
});
afterAll(async () => { await another?.$disconnect(); await database?.cleanup(); });

describe('persistent scoped rate limits', () => {
  it('preserves counters across connections and isolates policies', async () => {
    expect(await first.consume('a', 'restart', 1, 60_000)).toBe(true);
    expect(await second.consume('a', 'restart', 1, 60_000)).toBe(false);
    await another.$disconnect();
    second = new RateLimitService(another);
    expect(await second.consume('a', 'restart', 1, 60_000)).toBe(false);
    expect(await second.consume('b', 'restart', 1, 60_000)).toBe(true);
  });
  it('admits exactly ten of twenty concurrent requests across instances', async () => {
    const instances = [first, second];
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => instances[i % 2]!.consume('race', 'concurrent', 10, 60_000)));
    expect(results.filter(Boolean)).toHaveLength(10);
  });
  it('skips a locked counter while a different connection renews its expired window', async () => {
    await first.consume('cleanup-race', 'subject', 1, 60_000);
    await database.prisma.$executeRaw`UPDATE rate_limit_counters SET window_start = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE scope = 'cleanup-race'`;
    let release!: () => void;
    let renewed!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>(resolve => { renewed = resolve; });
    const writer = database.prisma.$transaction(async tx => {
      await tx.$executeRaw`UPDATE rate_limit_counters SET window_start = clock_timestamp(), expires_at = clock_timestamp() + interval '1 minute', count = 1 WHERE scope = 'cleanup-race'`;
      renewed();
      await held;
    });
    await Promise.race([ready, writer]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const completed = await Promise.race([cleanup.cleanup(new Date()), new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1000); })]);
      expect(completed).toBe(0);
    } finally {
      clearTimeout(timer);
      release();
      await writer;
    }
    expect(await second.consume('cleanup-race', 'subject', 1, 60_000)).toBe(false);
  });
  it('starts fresh after expiration and never prunes a still-blocked window', async () => {
    await first.consume('expire', 'ordinary', 1, 60_000);
    await first.consume('expire', 'paused', 1, 60_000);
    await database.prisma.$executeRaw`UPDATE rate_limit_counters SET window_start = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE scope = 'expire'`;
    await database.prisma.$executeRaw`UPDATE rate_limit_counters SET blocked_until = now() + interval '1 minute' WHERE scope = 'expire' AND subject_key = ${createHash('sha256').update('paused').digest('hex')}`;
    expect(await cleanup.cleanup(new Date())).toBe(1);
    expect(await second.consume('expire', 'paused', 1, 60_000)).toBe(false);
    expect(await second.consume('expire', 'ordinary', 1, 60_000)).toBe(true);
  });
});
