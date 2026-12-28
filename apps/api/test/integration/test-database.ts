import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { PrismaClient } from '@bidplace/database';
import { localMediaDirectory } from '../../src/core/media/media-object-store';

const DEFAULT_INTEGRATION_DATABASE_URL =
  'postgresql://auction:auction@127.0.0.1:5432/bidplace_integration?schema=public';

const ALLOWED_TEST_DATABASE_NAME = /(?:^|_)(integration|test)(?:_|$)/;
const INTEGRATION_SCHEMA_PREFIX = 'itest_';

export type IntegrationDatabaseContext = {
  readonly prisma: PrismaClient;
  readonly databaseUrl: string;
  readonly schemaName: string;
  readonly cleanup: () => Promise<void>;
};

function getDatabaseName(url: URL): string {
  const databaseName = url.pathname.replace(/^\//, '');

  if (!databaseName) {
    throw new Error('Integration database URL must include a database name');
  }

  return databaseName;
}

function assertSafeIntegrationDatabaseUrl(databaseUrl: string): URL {
  const url = new URL(databaseUrl);
  const databaseName = getDatabaseName(url);

  if (!['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new Error('Integration database URL must use the PostgreSQL protocol');
  }
  const socket = url.searchParams.get('host');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      (socket !== null && !socket.startsWith('/')))
    throw new Error('Loopback integration database required');

  if (databaseName !== 'bidplace_e2e' && !ALLOWED_TEST_DATABASE_NAME.test(databaseName)) {
    throw new Error(
      `Refusing to use non-test integration database "${databaseName}"`,
    );
  }

  return url;
}

function createSchemaName(prefix: string): string {
  return `${prefix}${randomUUID().replace(/-/g, '')}`;
}

function buildSchemaUrl(url: URL, schemaName: string): string {
  const schemaUrl = new URL(url.toString());
  schemaUrl.searchParams.set('schema', schemaName);
  return schemaUrl.toString();
}

function buildAdminDatabaseUrl(url: URL): string {
  const adminUrl = new URL(url.toString());
  adminUrl.pathname = '/postgres';
  adminUrl.searchParams.set('schema', 'public');
  return adminUrl.toString();
}

function assertSafeIdentifier(identifier: string, entity: string): void {
  if (!/^[a-zA-Z0-9_]+$/.test(identifier)) {
    throw new Error(`Unsafe ${entity} identifier "${identifier}"`);
  }
}

async function ensureDatabaseExists(databaseUrl: URL): Promise<void> {
  const databaseName = getDatabaseName(databaseUrl);
  const adminClient = new PrismaClient({
    datasources: {
      db: {
        url: buildAdminDatabaseUrl(databaseUrl),
      },
    },
  });

  try {
    const existing = await adminClient.$queryRaw<Array<{ datname: string }>>`
      SELECT datname
      FROM pg_database
      WHERE datname = ${databaseName}
    `;

    if (existing.length > 0) {
      return;
    }

    assertSafeIdentifier(databaseName, 'database');
    await adminClient.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await adminClient.$disconnect();
  }
}

function migrateSchema(databaseUrl: string): void {
  const databasePackageDir = resolve(__dirname, '../../../../packages/database');
  const stage = mkdtempSync(join(tmpdir(), 'bidplace-integration-migrate-'));
  try {
    cpSync(join(databasePackageDir, 'prisma'), join(stage, 'prisma'), { recursive: true });
    const resolveFromDatabasePackage = createRequire(
      resolve(databasePackageDir, 'package.json'),
    );
    const prismaCliPath = resolveFromDatabasePackage.resolve('prisma/build/index.js');

    execFileSync(
      process.execPath,
      [prismaCliPath, 'migrate', 'deploy', '--schema=prisma/schema.prisma'],
      {
        cwd: stage,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
          DATABASE_URL: databaseUrl,
          NODE_ENV: 'test',
        },
        stdio: 'pipe',
      },
    );
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

async function dropSchema(databaseUrl: URL, schemaName: string): Promise<void> {
  assertSafeIdentifier(schemaName, 'schema');

  const adminClient = new PrismaClient({
    datasources: {
      db: {
        url: buildSchemaUrl(databaseUrl, 'public'),
      },
    },
  });

  try {
    await adminClient.$executeRawUnsafe(
      `DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`,
    );
  } finally {
    await adminClient.$disconnect();
  }
}

export async function createIntegrationDatabaseContext(schemaPrefix: 'itest_' | 'auth_browser_' = INTEGRATION_SCHEMA_PREFIX): Promise<IntegrationDatabaseContext> {
  const baseUrl = assertSafeIntegrationDatabaseUrl(
    process.env.INTEGRATION_DATABASE_URL ?? DEFAULT_INTEGRATION_DATABASE_URL,
  );
  const schemaName = createSchemaName(schemaPrefix);
  const databaseUrl = buildSchemaUrl(baseUrl, schemaName);

  let prisma: PrismaClient | undefined;
  try {
    await ensureDatabaseExists(baseUrl);
    migrateSchema(databaseUrl);
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    await prisma.$connect();
    const connected = prisma;
    return {
      prisma: connected,
      databaseUrl,
      schemaName,
      cleanup: async () => {
        try {
          try { await connected.$disconnect(); }
          finally { await dropSchema(baseUrl, schemaName); }
        } finally {
          // Each helper creates a random schema; only that schema's temp objects are removed.
          rmSync(localMediaDirectory(databaseUrl), { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    try { await prisma?.$disconnect(); }
    finally { await dropSchema(baseUrl, schemaName); }
    throw error;
  }
}
