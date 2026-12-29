import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { type PrismaClient } from '@bidplace/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

const repositoryRoot = resolve(__dirname, '../../../..');
const scriptPath = resolve(
  repositoryRoot,
  'scripts/ops/commerce-inventory.mjs',
);
const libPath = resolve(
  repositoryRoot,
  'scripts/ops/lib/commerce-inventory.mjs',
);

let context: IntegrationDatabaseContext;
let prisma: PrismaClient;
let inventoryLib: {
  reportContainsSecrets: (text: string) => boolean;
};

beforeAll(async () => {
  context = await createIntegrationDatabaseContext();
  prisma = context.prisma;
  inventoryLib = await import(pathToFileURL(libPath).href);
});

afterAll(async () => context?.cleanup());

function runInventory(
  args: string[] = [],
  env: NodeJS.ProcessEnv = {},
): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: repositoryRoot,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: 'test',
      APP_ENV: 'local',
      DATABASE_URL: context.databaseUrl,
      ...env,
    },
    encoding: 'utf8',
  });
}

function parseStdout(result: ReturnType<typeof spawnSync>) {
  expect(result.error).toBeUndefined();
  expect(result.status, String(result.stderr)).toBe(0);
  return JSON.parse(String(result.stdout)) as {
    mode: string;
    writes: boolean;
    environment: { nodeEnv: string; appEnv: string };
    target: { database: string; schema: string };
    inventory: {
      listingTotal: number;
      listingsByStatus: Record<string, number>;
      bids: number;
      listingsRequiringDecision: Array<{
        id: string;
        status: string;
        workId: string;
      }>;
    };
  };
}

async function createListings() {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
  const owner = await prisma.user.create({
    data: {
      email: `owner.${suffix}@inventory.test`,
      passwordHash: 'test',
      displayName: 'Owner',
    },
  });
  const author = await prisma.author.create({ data: { userId: owner.id } });
  const startsAt = new Date('2026-09-07T10:00:00Z');
  const endsAt = new Date('2026-09-08T10:00:00Z');
  const listing = async (
    label: string,
    status: 'SCHEDULED' | 'LIVE' | 'ENDED',
  ) => {
    const work = await prisma.work.create({
      data: { authorId: author.id, publicId: label + suffix, title: label },
    });
    return prisma.listing.create({
      data: {
        workId: work.id,
        type: 'AUCTION',
        status,
        currency: 'BYN',
        priceMinor: 1000,
        currentPriceMinor: 1000,
        startsAt,
        originalEndsAt: endsAt,
        endsAt,
        stepRuleVersion: 'BYN_V1',
        endedAt: status === 'ENDED' ? endsAt : null,
      },
    });
  };
  const [scheduled, live, ended] = await Promise.all([
    listing('sch', 'SCHEDULED'),
    listing('liv', 'LIVE'),
    listing('end', 'ENDED'),
  ]);
  return { scheduled, live, ended };
}

describe('read-only commerce inventory', () => {
  it('refuses write flags and unknown environments before connecting writes', () => {
    const apply = runInventory(['--apply']);
    expect(apply.status).not.toBe(0);
    expect(apply.stderr).toMatch(/refuses --apply/);

    const unknownEnv = runInventory([], { APP_ENV: 'preview' });
    expect(unknownEnv.status).not.toBe(0);
    expect(unknownEnv.stderr).toMatch(/Unknown APP_ENV "preview"/);
  });

  it('reports leftover listing totals and decision ids without mutating or leaking secrets', async () => {
    const created = await createListings();
    const first = runInventory();
    const body = parseStdout(first);

    expect(body.mode).toBe('read-only');
    expect(body.writes).toBe(false);
    expect(body.environment).toEqual({ nodeEnv: 'test', appEnv: 'local' });
    expect(body.target.database).toMatch(/(integration|test)/i);
    expect(body.inventory.listingTotal).toBe(3);
    expect(body.inventory.listingsByStatus).toMatchObject({
      SCHEDULED: 1,
      LIVE: 1,
      ENDED: 1,
    });
    expect(body.inventory.listingsRequiringDecision).toEqual(
      expect.arrayContaining([
        {
          id: created.scheduled.id,
          status: 'SCHEDULED',
          workId: created.scheduled.workId,
        },
        {
          id: created.live.id,
          status: 'LIVE',
          workId: created.live.workId,
        },
      ]),
    );
    expect(body.inventory.listingsRequiringDecision).toHaveLength(2);
    expect(first.stdout).not.toContain(created.ended.id);
    expect(inventoryLib.reportContainsSecrets(String(first.stdout))).toBe(
      false,
    );
    expect(first.stdout).not.toContain('://');
    expect(first.stdout).not.toContain('auction:auction');

    const statusesAfter = await prisma.listing.findMany({
      select: { id: true, status: true },
      orderBy: { id: 'asc' },
    });
    const second = runInventory();
    parseStdout(second);
    const statusesAgain = await prisma.listing.findMany({
      select: { id: true, status: true },
      orderBy: { id: 'asc' },
    });
    expect(statusesAgain).toEqual(statusesAfter);
    expect(await prisma.auditEvent.count()).toBe(0);
  });
});
