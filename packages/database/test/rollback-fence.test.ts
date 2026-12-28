import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const cwd = resolve(__dirname, '..');
const command = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
  .scripts['db:rollback'] as string;
const allowedEnvironment = {
  PGHOST: '127.0.0.1',
  PGDATABASE: 'bidplace_rollback_test',
  BIDPLACE_CONFIRM_EMPTY_BASELINE_ROLLBACK: '1',
};

// Exercise the actual package command; a canary psql never connects anywhere.
function run(overrides: NodeJS.ProcessEnv = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'bidplace-rollback-fence-'));
  try {
    writeFileSync(join(directory, 'psql'), '#!/bin/sh\necho PSQL_INVOKED\n', {
      mode: 0o700,
    });
    return spawnSync('/bin/sh', ['-c', command], {
      cwd,
      env: {
        PATH: `${directory}:${process.env.PATH}`,
        ...allowedEnvironment,
        ...overrides,
      },
      encoding: 'utf8',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('empty baseline rollback command', () => {
  it.each([
    { PGHOST: 'prod.invalid' },
    { PGHOST: '127.0.0.1,prod.invalid' },
    { PGHOST: '/tmp/socket,prod.invalid' },
    { PGDATABASE: 'bidplace' },
    { PGDATABASE: 'bidplace_latest' },
    { PGHOSTADDR: '192.0.2.1' },
    { PGSERVICE: 'unverified' },
    { BIDPLACE_CONFIRM_EMPTY_BASELINE_ROLLBACK: '0' },
  ])(
    'refuses an unsafe or unconfirmed target before psql starts (%j)',
    (overrides) => {
      const result = run(overrides);
      expect(result.status).not.toBe(0);
      expect(result.stdout).not.toContain('PSQL_INVOKED');
    },
  );
  it.each(['localhost', '127.0.0.1', '::1', '/tmp/disposable-socket'])(
    'allows explicit local test target %s',
    (PGHOST) => {
      const result = run({ PGHOST });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('PSQL_INVOKED');
    },
  );
});
