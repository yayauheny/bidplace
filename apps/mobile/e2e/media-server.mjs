// Test transport only. This entry point is never imported by the production server.
import { assertDisposableDatabase } from './disposable-database.mjs';
import { NestFactory } from '../../../apps/api/node_modules/@nestjs/core/index.js';
import { AppModule } from '../../../apps/api/dist/app.module.js';
import { configureHttpApp } from '../../../apps/api/dist/bootstrap.js';
import { loadServerEnv } from '../../../apps/api/dist/core/config/env.js';
import {
  LocalMediaObjectStore,
  S3MediaObjectStore,
} from '../../../apps/api/dist/core/media/media-object-store.js';
import { CloudflarePublicMediaCache } from '../../../apps/api/dist/core/media/public-media-cache.js';
import { MediaLifecycleService } from '../../../apps/api/dist/core/media/media-lifecycle.service.js';
import { TickService } from '../../../apps/api/dist/core/tick/tick.service.js';
import { installMediaFixtureTransport } from './media-fixture-transport.mjs';

assertDisposableDatabase(process.env.E2E_DATABASE_URL);
if (process.env.DATABASE_URL !== process.env.E2E_DATABASE_URL)
  throw Error('Media fixture database mismatch');
if (process.env.NODE_ENV !== 'test')
  throw new Error('Test media transport requires NODE_ENV=test');
Object.assign(process.env, {
  MEDIA_STORAGE_PROVIDER: 's3',
  S3_ENDPOINT: 'https://127.0.0.1:1',
  S3_REGION: 'auto',
  S3_BUCKET: 'private',
  S3_PUBLIC_BUCKET: 'public',
  S3_ACCESS_KEY_ID: 'fixture',
  S3_SECRET_ACCESS_KEY: 'fixture',
  MEDIA_PUBLIC_BASE_URL: 'https://127.0.0.1:1',
  CLOUDFLARE_ZONE_ID: 'a'.repeat(32),
  CLOUDFLARE_CACHE_TOKEN: 'fixture',
});
const transport = installMediaFixtureTransport(
  process.env.E2E_DATABASE_URL,
  S3MediaObjectStore.prototype,
  (url) => LocalMediaObjectStore.forDatabase(url),
);
CloudflarePublicMediaCache.prototype.purge = async () => {};
const env = loadServerEnv();
const app = await NestFactory.create(AppModule.forRoot(env), { logger: false });
configureHttpApp(app, env);
const server = app.getHttpAdapter().getInstance();
server.get('/__media', async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', env.CORS_ORIGIN);
  if (typeof request.query.key !== 'string') return response.status(400).end();
  let value;
  try {
    value = await transport.readPublic(request.query.key);
  } catch {
    return response.status(400).end();
  }
  if (!value) return response.status(404).end();
  response.type(value.mimeType).send(Buffer.from(value.bytes));
});
server.post('/__media-fault', (request, response) => {
  const failPublic = request.query.fail === 'true';
  transport.failPublic(failPublic);
  response.json({ ok: true, failPublic });
});
server.post('/__media-run', async (_request, response) => {
  await app.get(MediaLifecycleService).drainPending();
  response.json({ ok: true });
});
await app.init();
// Dedicated media cases control lifecycle timing explicitly. The current
// central scheduler owns the timer, not MediaLifecycleService.
app.get(TickService).onModuleDestroy();
app.enableShutdownHooks();
await app.listen(Number(env.API_PORT), '127.0.0.1');
