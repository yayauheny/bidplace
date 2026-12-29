import assert from 'node:assert/strict';
import {
  assertDisposableDatabase,
  createMaintenanceDatabaseUrl,
} from './disposable-database.mjs';
const approved =
  'postgresql://fixture@127.0.0.1:55434/bidplace_e2e?schema=public';
const test = { nodeEnv: 'test' };
assert.equal(
  assertDisposableDatabase(approved, test).databaseName,
  'bidplace_e2e',
);
for (const refused of [
  '',
  approved.replace('bidplace_e2e', 'bidplace'),
  approved.replace('127.0.0.1', 'db.example.invalid'),
  approved.replace(':55434', ''),
  approved.replace('55434', '5432'),
  approved.replace('schema=public', 'host=db.example.invalid'),
  approved.replace('schema=public', 'schema=another'),
  approved + '&schema=another',
])
  assert.throws(() => assertDisposableDatabase(refused, test));
assert.throws(
  () => assertDisposableDatabase(approved, { nodeEnv: 'production' }),
  /NODE_ENV must be test/,
);
assert.equal(
  createMaintenanceDatabaseUrl(approved),
  approved.replace('/bidplace_e2e', '/postgres'),
);
