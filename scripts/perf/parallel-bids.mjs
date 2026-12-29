#!/usr/bin/env node
// The canonical load suite owns all 50 actors, HTTP, isolated PostgreSQL schemas,
// and cleanup. An existing user account/API/server is deliberately not accepted.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertDisposableTarget } from './bid-load-check.mjs';
const target = process.env.INTEGRATION_DATABASE_URL;
if (!target)
  throw Error(
    'Set INTEGRATION_DATABASE_URL to an explicit disposable local Bidplace test database',
  );
assertDisposableTarget({ baseUrl: 'http://127.0.0.1', databaseUrl: target });
const result = spawnSync(
  'pnpm',
  ['--filter', '@bidplace/api', 'test:performance'],
  {
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      NODE_ENV: 'test',
      INTEGRATION_DATABASE_URL: target,
    },
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
