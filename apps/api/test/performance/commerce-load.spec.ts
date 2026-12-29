import '../integration/commerce-legal-fixture';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir, loadavg } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createdListingSchema, type AuthPrincipal } from '@bidplace/contracts';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { TickService } from '../../src/core/tick/tick.service';
import {
  commerceActor,
  commerceWork,
  immediateAuction,
  bidInput,
} from '../integration/commerce-fixture';
import {
  createHttpTestApp,
  HttpTestClient,
  type HttpTestApp,
} from '../integration/http-test-app';
import { createIntegrationDatabaseContext } from '../integration/test-database';

const { assertDisposableTarget, bidLoadProblems, bidLatency } = createRequire(
  __filename,
)('../../../../scripts/perf/bid-load-check.mjs') as {
  assertDisposableTarget(input: { baseUrl: string; databaseUrl: string }): void;
  bidLatency(ms: number): { p95Ms: number; thresholdMs: number; pass: boolean };
  bidLoadProblems(input: {
    bids: Array<{ status: number; code?: string | undefined }>;
    tickStatus: number;
    orders: number;
    liveBids: number;
    maxStoredAmount: number | null;
    listing: { bid_count: number; current_price_minor: number | null };
  }): string[];
};
const tickKey = 'synthetic-internal-tick-load-test-32',
  password = 'synthetic-load-password-2026';
let evidence: string, passwordHash: string;
const reports: Array<{
  run: number;
  problems: string[];
  p95Ms: number;
  pass: boolean;
  accepted: number;
  results: Record<string, number>;
  postgres: string;
  load: number[];
}> = [];
beforeAll(async () => {
  const url = process.env.INTEGRATION_DATABASE_URL;
  if (!url)
    throw Error(
      'Explicit pre-provisioned disposable local database URL required',
    );
  assertDisposableTarget({ baseUrl: 'http://127.0.0.1', databaseUrl: url });
  evidence = await mkdtemp(join(tmpdir(), 'bidplace-load-evidence-'));
  passwordHash = await new PasswordHasherService().hash(password);
});
// All three samples are written even if the latency threshold is breached.
afterAll(async () => {
  if (evidence) {
    await writeFile(
      join(evidence, 'summary.json'),
      JSON.stringify(reports, null, 2),
    );
    console.info('Local synthetic load report: ' + evidence);
  }
});
it.each([1, 2, 3])(
  'measures 50 real concurrent bid responses and one settlement, run %i',
  async (run) => {
    const db = await createIntegrationDatabaseContext();
    let http: HttpTestApp | undefined;
    try {
      http = await createHttpTestApp(db.databaseUrl, undefined, {
        env: {
          COMMERCE_AUCTIONS_ENABLED: 'true',
          INTERNAL_TICK_SECRET: tickKey,
        },
      });
      http.app.get(TickService).onModuleDestroy();
      const login = async (actor: AuthPrincipal, index: number) => {
        const client = new HttpTestClient(
          http!.baseUrl,
          undefined,
          '192.0.2.' + (index + 1),
        );
        const response = await client.post('/auth/login', {
          email: actor.email,
          password,
        });
        expect(response.status).toBe(201);
        return client;
      };
      const seller = await commerceActor(db.prisma, 'USER', passwordHash);
      const work = await commerceWork(db.prisma, seller);
      const client = await login(seller, 0);
      const created = await client.post(
        '/works/' + work.id + '/listings',
        immediateAuction,
      );
      expect(created.status).toBe(201);
      const { id } = createdListingSchema.parse(await created.json());
      const buyers: HttpTestClient[] = [];
      for (let batch = 0; batch < 10; batch++) {
        const group = await Promise.all(
          Array.from({ length: 5 }, async (_, i) =>
            login(
              await commerceActor(db.prisma, 'USER', passwordHash),
              batch * 5 + i + 1,
            ),
          ),
        );
        buyers.push(...group);
      }
      expect((await client.get('/works/' + work.publicId + '/lot')).ok).toBe(
        true,
      );
      const load = loadavg();
      const bids = await Promise.all(
        buyers.map(async (buyer, i) => {
          const start = performance.now();
          const response = await buyer.post(
            '/listings/' + id + '/bids',
            bidInput(1000 + i * 500),
          );
          const body = (await response.json()) as { code?: string };
          return {
            ms: performance.now() - start,
            status: response.status,
            code: body.code,
          };
        }),
      );
      const live = await db.prisma.listing.findUniqueOrThrow({ where: { id } });
      const stored = await db.prisma.bid.aggregate({
        where: { listingId: id, voidedAt: null },
        _count: true,
        _max: { amountMinor: true },
      });
      await db.prisma
        .$executeRaw`UPDATE listings SET starts_at=clock_timestamp()-interval '2 days', original_ends_at=clock_timestamp()-interval '1 second', ends_at=clock_timestamp()-interval '1 second' WHERE id=${id}::uuid`;
      const tick = await fetch(http.baseUrl + '/api/internal/tick', {
        method: 'POST',
        headers: { 'X-Internal-Tick': tickKey },
      });
      const orders = await db.prisma.order.findMany({
        where: { listingId: id },
        select: { amountMinor: true, sourceBidId: true, buyerUserId: true },
      });
      const winner = await db.prisma.bid.findFirst({
        where: { listingId: id, voidedAt: null },
        orderBy: { amountMinor: 'desc' },
      });
      const problems = bidLoadProblems({
        bids,
        tickStatus: tick.status,
        orders: orders.length,
        listing: {
          bid_count: live.bidCount,
          current_price_minor: live.currentPriceMinor,
        },
        liveBids: stored._count,
        maxStoredAmount: stored._max.amountMinor,
      });
      if (
        !winner ||
        orders[0]?.sourceBidId !== winner.id ||
        orders[0]?.buyerUserId !== winner.bidderUserId ||
        orders[0]?.amountMinor !== winner.amountMinor
      )
        problems.push('wrong winner/snapshot');
      const timings = bids.map((x) => x.ms).sort((a, b) => a - b);
      const latency = bidLatency(
        timings[Math.ceil(timings.length * 0.95) - 1]!,
      );
      const [server] = await db.prisma.$queryRaw<
        { version: string }[]
      >`SELECT version() AS version`;
      const results: Record<string, number> = {};
      for (const b of bids) {
        const key = b.status + ':' + (b.code ?? 'accepted');
        results[key] = (results[key] ?? 0) + 1;
      }
      const report = {
        run,
        problems,
        p95Ms: Math.round(latency.p95Ms),
        pass: latency.pass,
        accepted: stored._count,
        results,
        postgres: server!.version,
        load,
      };
      reports.push(report);
      console.info(JSON.stringify(report));
      expect(problems).toEqual([]);
      expect(
        latency.pass,
        `p95 ${latency.p95Ms.toFixed(1)} ms exceeded 1500 ms`,
      ).toBe(true);
    } finally {
      try {
        await http?.close();
      } finally {
        await db.cleanup();
      }
    }
  },
);
