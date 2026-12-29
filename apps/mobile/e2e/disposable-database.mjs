const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function assertDisposableDatabase(
  databaseUrl,
  { nodeEnv = process.env.NODE_ENV } = {},
) {
  if (nodeEnv !== 'test')
    throw new Error('NODE_ENV must be test for E2E preparation');
  if (!databaseUrl) throw new Error('E2E_DATABASE_URL is required');
  const url = new URL(databaseUrl);
  if (!['postgresql:', 'postgres:'].includes(url.protocol))
    throw new Error('PostgreSQL URL required');
  if (url.pathname !== '/bidplace_e2e')
    throw new Error('E2E reset requires the bidplace_e2e database');
  if (!localHosts.has(url.hostname) || !url.port || url.port === '5432') {
    throw new Error(
      'E2E reset requires an isolated, explicit non-default loopback port',
    );
  }
  // Reject connection overrides as well as schema overrides before destructive preparation.
  const options = [...url.searchParams];
  if (
    options.length &&
    !(
      options.length === 1 &&
      options[0][0] === 'schema' &&
      options[0][1] === 'public'
    )
  ) {
    throw new Error('E2E reset permits only schema=public');
  }
  return { databaseName: 'bidplace_e2e' };
}

export function createMaintenanceDatabaseUrl(databaseUrl) {
  const url = new URL(databaseUrl);
  url.pathname = '/postgres';
  return url.toString();
}
