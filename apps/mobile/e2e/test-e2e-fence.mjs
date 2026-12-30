import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { legalFixtureFs } from '../../../apps/api/test/support/legal-fixture-fs.ts';
import { writeSyntheticLegalPack } from '../../../apps/api/test/support/synthetic-legal.ts';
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
