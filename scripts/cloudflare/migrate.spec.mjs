import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { readdirSync } from 'node:fs';
import { containerStopped, databaseGuardFailure } from '../../deploy/cloudflare/src/release-gate.ts';
import { baselineGateSql, root } from './config.mjs';

function rejected(args, databaseUrl) {
  const result = spawnSync(process.execPath, [join(root, 'scripts/cloudflare/migrate.mjs'), ...args], {
    encoding: 'utf8', env: { PATH: process.env.PATH, ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}) },
  });
  assert.notEqual(result.status, 0);
  return result.stderr;
}

test('migration requires explicit environment and production confirmation', () => {
  assert.match(rejected([], undefined), /Choose production/);
  assert.match(rejected(['production'], undefined), /confirm-production/);
  assert.match(rejected(['staging'], undefined), /Choose production/);
  assert.match(rejected(['production', '--confirm-production'], undefined), /Supply DATABASE_URL/);
});

test('pooled migration URLs are rejected without printing credentials', () => {
  const output = rejected(['production', '--confirm-production'],
    'postgresql://user:local-secret-canary@ep-test-pooler.neon.tech/neondb?sslmode=require');
  assert.match(output, /direct Neon hostname/);
  assert.doesNotMatch(output, /local-secret-canary/);
});

test('migration waits for a stopped container and no committable session', () => {
  assert.equal(containerStopped({ status: 'stopped' }), true);
  assert.equal(containerStopped({ status: 'stopped_with_code' }), true);
  assert.equal(containerStopped({ status: 'stopping' }), false);
  assert.equal(containerStopped({ status: 'running' }), false);
  assert.equal(containerStopped({ status: 'healthy' }), false);
  assert.equal(databaseGuardFailure('ERROR: blocking_database_sessions:2'), 'sessions');
  assert.equal(databaseGuardFailure('ERROR: approved_author_slug_missing:1'), 'author-slug');
  assert.equal(databaseGuardFailure('ERROR: baseline_migration_missing'), 'migration');
  assert.equal(databaseGuardFailure('password=local-secret-canary'), 'failed');
});

test('opening requires every clean baseline migration and the canonical author slug', () => {
  const migrations = readdirSync(join(root, 'packages/database/prisma/migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const migration of migrations) assert.ok(baselineGateSql.includes(migration));
  assert.match(baselineGateSql, /count\(DISTINCT migration_name\)/);
  assert.match(baselineGateSql, /finished_at IS NOT NULL/);
  assert.match(baselineGateSql, /rolled_back_at IS NULL/);
  assert.match(baselineGateSql, /FROM authors AS author/);
  assert.match(baselineGateSql, /account\.slug IS NULL/);
  assert.doesNotMatch(baselineGateSql, /seller_profiles|20261008040000_add_user_slug/);
});

test('invalid or non-Neon migration URLs fail without printing credentials', () => {
  for (const url of ['not-a-url-local-secret-canary',
    'postgresql://user:local-secret-canary@db.example.invalid/database?sslmode=require',
    'postgresql://user:local-secret-canary@ep-test.neon.tech/database']) {
    const output = rejected(['production', '--confirm-production'], url);
    assert.doesNotMatch(output, /local-secret-canary/);
    assert.match(output, /Invalid migration DATABASE_URL|Neon endpoint with sslmode=require/);
  }
});
