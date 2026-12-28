import { defineConfig } from '@playwright/test';

// Maintained mobile-web release gate. Visual 390 Chromium+WebKit coverage
// is `test:e2e:stabilization`. Auction/Pen specs were deleted with commerce
// chrome and must not be reintroduced without an explicit ignore reason.

const apiPort = process.env.E2E_API_PORT ?? '3001';
const webPort = process.env.E2E_WEB_PORT ?? '8081';
const apiBaseURL = `http://localhost:${apiPort}`;
const webBaseURL = `http://localhost:${webPort}`;
const databaseUrl =
  process.env.E2E_DATABASE_URL ??
  'postgresql://auction:auction@127.0.0.1:5432/bidplace_e2e?schema=public';

export default defineConfig({
  testDir: './e2e',
  // R2 transport fault scenarios have their own server in playwright.media.config.ts.
  // Auth-abuse browser cases need the cookie proxy and an auth_browser_* database.
  // They are owned by playwright.auth-abuse.config.ts.
  // Real commerce uses playwright.commerce-live.config.ts: guarded 55434 schemas, no reset.
  // Live sheet acceptance uses an already running seeded dev server.
  testIgnore: [
    '**/commerce-live.spec.ts',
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
        'corepack pnpm --filter @bidplace/database generate && corepack pnpm --filter @bidplace/api... build && node apps/mobile/e2e/prepare.mjs && node apps/api/dist/main.js',
      cwd: '../..',
      url: `${apiBaseURL}/api/health/ready`,
      reuseExistingServer: false,
      env: {
        NODE_ENV: 'test',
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
        TURNSTILE_VERIFIER: 'test',
        TURNSTILE_HOSTNAME: 'localhost',
      },
    },
    {
      command: `corepack pnpm --filter @bidplace/mobile run build:api-client && corepack pnpm --filter @bidplace/design-tokens build && corepack pnpm --filter @bidplace/mobile exec expo start --web --clear --port ${webPort}`,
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
