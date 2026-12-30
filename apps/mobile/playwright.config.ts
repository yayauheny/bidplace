import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { defineConfig } from '@playwright/test';

// Maintained mobile-web browser gate. The focused visual matrix is
// `test:e2e:stabilization`; retired features are not current visual subjects.

const apiPort = process.env.E2E_API_PORT ?? '3001';
const webPort = process.env.E2E_WEB_PORT ?? '8081';
const apiBaseURL = `http://localhost:${apiPort}`;
const webBaseURL = `http://localhost:${webPort}`;
const databaseUrl = process.env.E2E_DATABASE_URL ?? '';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/support/public-portfolio-setup.ts',
  // R2 transport fault scenarios have their own server in playwright.media.config.ts.
  // Auth-abuse browser cases need the cookie proxy and an auth_browser_* database.
  // They are owned by playwright.auth-abuse.config.ts.
  // Current commerce uses playwright.auth-abuse.config.ts: guarded random local schemas, no reset.
  // Live sheet acceptance uses an already running seeded dev server.
  testIgnore: [
    '**/photo-harness/**', // Separate Expo app root; owned by its Playwright config.
    '**/commerce-wave3-live.spec.ts',
    '**/commerce-wave3-admin-live.spec.ts',
    '**/work-media-lifecycle.spec.ts',
    '**/auth-abuse.spec.ts',
    '**/auth-wave1-live.spec.ts',
    '**/portfolio-wave2-live.spec.ts',
    '**/sheet-live.spec.ts',
  ],
  globalTimeout: 45 * 60_000,
  timeout: 60_000,
  workers: 1,
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  use: {
    baseURL: webBaseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command:
        'corepack pnpm build:api && node apps/mobile/e2e/prepare.mjs && node apps/mobile/e2e/local-api.mjs',
      cwd: '../..',
      url: `${apiBaseURL}/api/health/ready`,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
        BIDPLACE_ENV_FILE: join(
          tmpdir(),
          'bidplace-e2e-no-dotenv-' + randomUUID(),
        ),
        EXPO_NO_DOTENV: '1',
        APP_ENV: 'local',
        API_PORT: apiPort,
        E2E_API_PORT: apiPort,
        E2E_WEB_PORT: webPort,
        CORS_ORIGIN: webBaseURL,
        TRUST_PROXY: 'true',
        DATABASE_URL: databaseUrl,
        E2E_DATABASE_URL: databaseUrl,
        SESSION_SECRET: 'e2e-jwt-secret',
        OTP_HASH_SECRET: 'e2e-only-otp-hash-placeholder-20261025',
        TEST_EMAIL_FILE: 'apps/mobile/e2e/.email.jsonl',
        TEST_EMAIL_BYPASS: 'false',
        MEDIA_STORAGE_PROVIDER: 'local',
        PASSWORD_RESET_URL_BASE: webBaseURL,
        TURNSTILE_VERIFIER: 'test',
        TURNSTILE_HOSTNAME: 'localhost',
      },
    },
    {
      command: `corepack pnpm --filter @bidplace/mobile run build:api-client && corepack pnpm --filter @bidplace/design-tokens build && corepack pnpm --filter @bidplace/mobile exec expo start --web --host localhost --clear --port ${webPort}`,
      cwd: '../..',
      url: webBaseURL,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'development',
        EXPO_NO_DOTENV: '1',
        EXPO_PUBLIC_API_URL: apiBaseURL,
        EXPO_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
      },
    },
  ],
});
