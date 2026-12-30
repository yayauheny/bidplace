import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { legalFixtureFs } from '../../../apps/api/test/support/legal-fixture-fs.ts';
import { writeSyntheticLegalPack } from '../../../apps/api/test/support/synthetic-legal.ts';
import { installMediaFixtureTransport } from './media-fixture-transport.mjs';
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

const scratch = fs.mkdtempSync(join(tmpdir(), 'bidplace-legal-fence-'));
try {
  const packaged = join(scratch, 'packaged');
  const synthetic = join(scratch, 'synthetic');
  fs.mkdirSync(packaged);
  fs.mkdirSync(synthetic);
  writeSyntheticLegalPack(synthetic, 'portfolio');
  const filename = '01-user-agreement.md';
  const original = join(packaged, filename);
  const unrelated = join(scratch, filename);
  fs.writeFileSync(original, 'unpublished');
  fs.writeFileSync(unrelated, 'unrelated');
  const fixture = legalFixtureFs(fs, () => synthetic, packaged);
  assert.match(
    fixture.readFileSync(original, 'utf8'),
    /portfolio-legal-2030-01-01/,
  );
  assert.equal(fs.readFileSync(original, 'utf8'), 'unpublished');
  assert.equal(fixture.readFileSync(unrelated, 'utf8'), 'unrelated');
  assert.equal(
    fixture.existsSync(join(packaged, '02-privacy-policy.md')),
    true,
  );
  assert.equal(fs.existsSync(join(packaged, '02-privacy-policy.md')), false);
  assert.equal(
    fixture.existsSync(join(scratch, '02-privacy-policy.md')),
    false,
  );
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

const calls = [];
const local = Object.fromEntries(
  ['get', 'head', 'put', 'delete'].map((method) => [
    method,
    async (...args) => {
      calls.push([method, ...args]);
      return args[1];
    },
  ]),
);
const remote = Object.fromEntries(
  ['get', 'head', 'put', 'delete'].map((method) => [
    method,
    () => {
      throw Error('A media operation escaped the fixture');
    },
  ]),
);
let created = false;
const factory = (url) => {
  assert.equal(url, approved);
  created = true;
  return local;
};
assert.throws(() =>
  installMediaFixtureTransport(approved, remote, factory, 'production'),
);
assert.throws(() =>
  installMediaFixtureTransport(
    approved.replace('127.0.0.1', 'db.example.invalid'),
    remote,
    factory,
    'test',
  ),
);
assert.equal(created, false);
const transport = installMediaFixtureTransport(
  approved,
  remote,
  factory,
  'test',
);
const signal = new AbortController().signal;
const value = { bytes: Buffer.from('synthetic'), mimeType: 'image/webp' };
const identity = {
  sha256: 'synthetic',
  byteLength: value.bytes.length,
  mimeType: value.mimeType,
};
assert.equal(await remote.get('PRIVATE', 'seed', signal), 'seed');
assert.equal(await remote.head('PRIVATE', 'seed', signal), 'seed');
await remote.put('PRIVATE', 'seed', value, identity, signal);
await remote.delete('PRIVATE', 'seed', signal);
transport.failPublic(true);
await assert.rejects(
  () => remote.put('PUBLIC', 'public', value, identity, signal),
  /Test provider outage/,
);
transport.failPublic(false);
await remote.put('PUBLIC', 'public', value, identity, signal);
assert.equal(await transport.readPublic('public'), 'public');
assert.deepEqual(calls, [
  ['get', 'PRIVATE', 'seed', signal],
  ['head', 'PRIVATE', 'seed', signal],
  ['put', 'PRIVATE', 'seed', value, identity, signal],
  ['delete', 'PRIVATE', 'seed', signal],
  ['put', 'PUBLIC', 'public', value, identity, signal],
  ['get', 'PUBLIC', 'public'],
]);
