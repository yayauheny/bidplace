// Import only in commerce-enabled Vitest files. There is deliberately no runtime switch
// for substituting legal text: real builds can read only the operator's published pack.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, vi } from 'vitest';
import { writeSyntheticLegalPack } from '../support/synthetic-legal';

const fixture = vi.hoisted(() => ({ directory: '' }));
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const { legalFixtureFs } = await import('../support/legal-fixture-fs');
  return legalFixtureFs(actual, () => fixture.directory);
});

beforeAll(() => {
  fixture.directory = mkdtempSync(join(tmpdir(), 'bidplace-commerce-legal-'));
  writeSyntheticLegalPack(fixture.directory, 'commerce');
});
afterAll(() => {
  if (fixture.directory)
    rmSync(fixture.directory, { recursive: true, force: true });
});
