// Start the production modules for browser tests, bound to loopback only. No
// deployed configuration, real external transport or developer env file is needed.
import { NestFactory } from '../../../apps/api/node_modules/@nestjs/core/index.js';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { legalFixtureFs } from '../../../apps/api/test/support/legal-fixture-fs.ts';
import { writeSyntheticLegalPack } from '../../../apps/api/test/support/synthetic-legal.ts';
import { assertDisposableDatabase } from './disposable-database.mjs';

assertDisposableDatabase(process.env.E2E_DATABASE_URL);

// Test-only, process-local fixture for the actual legal loader and consent digest.
// The disposable DB guard runs first; packaged and source documents remain untouched.
const legalDirectory = fs.mkdtempSync(join(tmpdir(), 'bidplace-e2e-legal-'));
process.once('exit', () =>
  fs.rmSync(legalDirectory, { recursive: true, force: true }),
);
writeSyntheticLegalPack(legalDirectory, 'portfolio');
const { existsSync, readFileSync } = legalFixtureFs(
  { ...fs },
  () => legalDirectory,
  resolve(import.meta.dirname, '../../../apps/api/dist/auth/legal'),
);
fs.existsSync = existsSync;
fs.readFileSync = readFileSync;

const { AppModule } = await import('../../../apps/api/dist/app.module.js');
const { configureHttpApp } =
  await import('../../../apps/api/dist/bootstrap.js');
const { parseServerEnv } =
  await import('../../../apps/api/dist/core/config/env.js');
const env = parseServerEnv({
  APP_ENV: 'local',
  NODE_ENV: 'test',
  SESSION_SECRET: 'browser-only-synthetic-session-key',
  OTP_HASH_SECRET: 'browser-only-synthetic-otp-key-for-tests',
  DATABASE_URL: process.env.E2E_DATABASE_URL,
  API_PORT: process.env.E2E_API_PORT,
  CORS_ORIGIN: process.env.CORS_ORIGIN,
  PASSWORD_RESET_URL_BASE: process.env.CORS_ORIGIN,
  TEST_EMAIL_FILE: process.env.TEST_EMAIL_FILE,
  TEST_EMAIL_BYPASS: 'false',
  TRUST_PROXY: 'true',
  TURNSTILE_VERIFIER: 'test',
  TURNSTILE_HOSTNAME: 'localhost',
});
const app = await NestFactory.create(AppModule.forRoot(env));
configureHttpApp(app, env);
app.enableShutdownHooks();
await app.listen(env.API_PORT, '127.0.0.1');
