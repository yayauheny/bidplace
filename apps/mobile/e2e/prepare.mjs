import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

import { PrismaClient } from '../../../packages/database/dist/index.js';

import {
  assertDisposableDatabase,
  createMaintenanceDatabaseUrl,
} from './disposable-database.mjs';

const root = resolve(import.meta.dirname, '../../..');
const databaseUrl = process.env.E2E_DATABASE_URL;
const e2e = resolve(root, 'apps/mobile/e2e');
const guard = assertDisposableDatabase(databaseUrl, {
  nodeEnv: process.env.NODE_ENV,
});

const adminClient = new PrismaClient({
  datasources: {
    db: {
      url: createMaintenanceDatabaseUrl(databaseUrl),
    },
  },
});

try {
  await adminClient.$executeRawUnsafe(
    `CREATE DATABASE "${guard.databaseName}"`,
  );
} catch (error) {
  if (
    !(
      typeof error === 'object' &&
      error !== null &&
      (('code' in error && error.code === '42P04') ||
        ('meta' in error &&
          error.meta &&
          typeof error.meta === 'object' &&
          'code' in error.meta &&
          error.meta.code === '42P04'))
    )
  ) {
    throw error;
  }
} finally {
  await adminClient.$disconnect();
}

// Keep Prisma away from any developer env files. The explicit local URL above
// is the only database target and no generated client is needed during migration.
const stage = await mkdtemp(join(tmpdir(), 'bidplace-e2e-migrate-'));
const schema = resolve(root, 'packages/database/prisma');
try {
  await cp(join(schema, 'schema.prisma'), join(stage, 'schema.prisma'));
  await cp(join(schema, 'migrations'), join(stage, 'migrations'), {
    recursive: true,
  });
  execFileSync(
    process.execPath,
    [
      resolve(root, 'packages/database/node_modules/prisma/build/index.js'),
      'migrate',
      'reset',
      '--force',
      '--skip-seed',
      '--skip-generate',
      '--schema=schema.prisma',
    ],
    {
      cwd: stage,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        DATABASE_URL: databaseUrl,
        NODE_ENV: 'test',
      },
      stdio: 'inherit',
    },
  );
} finally {
  await rm(stage, { recursive: true, force: true });
}

await mkdir(e2e, { recursive: true });
await rm(resolve(e2e, '.email.jsonl'), { force: true });
await rm(resolve(e2e, '.otp.jsonl'), { force: true });
await rm(resolve(e2e, '.state.json'), { force: true });

const prisma = new PrismaClient({
  datasources: { db: { url: databaseUrl } },
});

await prisma.category.create({
  data: {
    slug: 'e2e-art',
    name: 'E2E art',
  },
});
await prisma.$disconnect();
