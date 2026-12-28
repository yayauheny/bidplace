import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const {
  PGHOST,
  PGDATABASE,
  PGHOSTADDR,
  PGSERVICE,
  BIDPLACE_CONFIRM_EMPTY_BASELINE_ROLLBACK,
} = process.env;
const localHost =
  PGHOST &&
  !PGHOST.includes(',') &&
  (['localhost', '127.0.0.1', '::1'].includes(PGHOST) ||
    PGHOST.startsWith('/'));
const disposable =
  PGDATABASE &&
  /^[a-z0-9_]+$/.test(PGDATABASE) &&
  /(^|_)(test|integration|e2e|restore)(_|$)/.test(PGDATABASE);

// libpq service/hostaddr settings can override the explicitly validated target.
if (
  !localHost ||
  !disposable ||
  PGHOSTADDR ||
  PGSERVICE ||
  BIDPLACE_CONFIRM_EMPTY_BASELINE_ROLLBACK !== '1'
) {
  console.error(
    'Rollback requires explicit local PGHOST, disposable PGDATABASE, no PGHOSTADDR/PGSERVICE and BIDPLACE_CONFIRM_EMPTY_BASELINE_ROLLBACK=1.',
  );
  process.exitCode = 1;
} else {
  const sql = fileURLToPath(
    new URL('../prisma/rollback/drop-empty-baseline.sql', import.meta.url),
  );
  const result = spawnSync(
    'psql',
    ['-X', '-v', 'confirm_empty_baseline=1', '-f', sql],
    { stdio: 'inherit' },
  );
  process.exitCode = result.status ?? 1;
}
