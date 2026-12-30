import { assertDisposableDatabase } from './disposable-database.mjs';

/** Local fixture bytes and the browser server always share the disposable DB namespace. */
export function installMediaFixtureTransport(
  databaseUrl,
  s3,
  createLocalStore,
  nodeEnv = process.env.NODE_ENV,
) {
  assertDisposableDatabase(databaseUrl, { nodeEnv });
  const local = createLocalStore(databaseUrl);
  let failPublic = false;
  Object.assign(s3, {
    get: local.get.bind(local),
    head: local.head.bind(local),
    async put(tier, key, value, identity, signal) {
      if (tier === 'PUBLIC' && failPublic)
        throw new Error('Test provider outage');
      await local.put(tier, key, value, identity, signal);
    },
    delete: local.delete.bind(local),
  });
  return {
    readPublic: (key) => local.get('PUBLIC', key),
    failPublic: (value) => {
      failPublic = value;
    },
  };
}
