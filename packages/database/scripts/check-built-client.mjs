// Run explicitly against a disposable local PostgreSQL database after package build.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const testUrl = process.env.BIDPLACE_DB_CLIENT_TEST_URL;
assert(testUrl, 'Set BIDPLACE_DB_CLIENT_TEST_URL explicitly');
const url = new URL(testUrl);
assert(['postgresql:', 'postgres:'].includes(url.protocol));
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
assert(/test/i.test(url.pathname), 'Use a disposable test database');
const host = url.searchParams.get('host');
assert(!host || host.startsWith('/'), 'Only local PostgreSQL is allowed');
assert(!process.env.PRISMA_QUERY_ENGINE_LIBRARY, 'Unset the engine override to test the packaged binary');

const source = new URL('../src/generated/prisma/', import.meta.url);
const target = new URL('../dist/generated/prisma/', import.meta.url);
const engines = readdirSync(source).filter((file) => file.endsWith('.node'));
assert(engines.length > 0, 'Generated Prisma native engine missing');
for (const engine of engines) {
  assert(existsSync(new URL(engine, target)), `Built Prisma native engine missing: ${engine}`);
}

const { PrismaClient } = createRequire(import.meta.url)('../dist/index.js');
const prisma = new PrismaClient({ datasourceUrl: testUrl });
try {
  assert.deepEqual(await prisma.$queryRaw`SELECT 1 AS result`, [{ result: 1 }]);
  console.log('Built Prisma client and native engine are ready');
} finally {
  await prisma.$disconnect();
}
