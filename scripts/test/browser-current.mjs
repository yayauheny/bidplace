#!/usr/bin/env node
// Run the current real user journeys without touching a developer DB, an env file,
// external email, R2 or the canonical legal documents. Requires installed browsers.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile, cp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('../..', import.meta.url)),
  mobile = join(root, 'apps/mobile');
const target = new URL(
  process.env.INTEGRATION_DATABASE_URL ?? 'http://missing.invalid',
);
if (
  !['postgresql:', 'postgres:'].includes(target.protocol) ||
  !['127.0.0.1', 'localhost'].includes(target.hostname) ||
  !target.port ||
  target.port === '5432' ||
  !/^\/bidplace_(?:[a-z0-9_]+_)?(?:test|integration)$/.test(target.pathname) ||
  (target.searchParams.has('host') &&
    !target.searchParams.get('host').startsWith('/'))
)
  throw Error(
    'Explicit isolated loopback Bidplace test database on a non-default port required',
  );
const scratch = await mkdtemp(join(tmpdir(), 'bidplace-current-browser-'));
const env = Object.fromEntries(
  ['PATH', 'HOME', 'TMPDIR', 'SystemRoot', 'CI', 'PLAYWRIGHT_BROWSERS_PATH']
    .filter((key) => process.env[key])
    .map((key) => [key, process.env[key]]),
);
Object.assign(env, {
  BIDPLACE_ENV_FILE: join(scratch, 'no-dotenv'),
  EXPO_NO_DOTENV: '1',
  EXPO_NO_TELEMETRY: '1',
  EXPO_PUBLIC_APP_ENV: 'local',
  EXPO_PUBLIC_API_URL: 'http://127.0.0.1:48182',
  EXPO_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  NODE_ENV: 'test',
});
const screenDir = await mkdtemp(join(tmpdir(), 'bidplace-commerce-screens-'));
// Fixed loopback ports are shared by the browser bundle and the test API. Refuse an
// occupied one before starting any child; never adopt or stop another local service.
async function assertFreePort(port) {
  const probe = createServer();
  await new Promise((ok, fail) => {
    probe.once('error', fail);
    probe.listen(port, '127.0.0.1', () => probe.close(ok));
  });
}
const children = new Set();
let interrupted = false;
let activeApi;
function interrupt() {
  interrupted = true;
  // The owned API drops its random schema on the stop-file handshake in finally.
  // Interrupt the active command, but let that cleanup finish rather than killing it.
  for (const child of children) if (child !== activeApi) stop(child);
}
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
function start(bin, args, extra = {}, cwd = root, stdio = 'inherit') {
  if (interrupted) throw Error('Browser suite interrupted');
  const child = spawn(bin, args, {
    cwd,
    env: { ...env, ...extra },
    stdio,
    detached: process.platform !== 'win32',
  });
  const exit = new Promise((done, fail) => {
    child.once('error', fail);
    child.once('exit', (code, signal) => done(code ?? (signal ? 1 : 0)));
  });
  children.add(child);
  exit.then(
    () => children.delete(child),
    () => children.delete(child),
  );
  return { child, exit };
}
async function run(bin, args, extra, cwd) {
  const { exit } = start(bin, args, extra, cwd);
  const status = await exit;
  if (status !== 0)
    throw Error(bin + ' ' + args.join(' ') + ' failed (' + status + ')');
}
function stop(child) {
  if (!child || !children.has(child)) return;
  try {
    if (process.platform === 'win32') child.kill();
    else process.kill(-child.pid, 'SIGTERM');
  } catch (e) {
    if (e.code !== 'ESRCH') throw e;
  }
}
async function waitReady(check, process, timeout = 60000) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    if (interrupted) throw Error('Browser suite interrupted');
    if (!children.has(process.child))
      throw Error('Local test server stopped before readiness');
    try {
      const ready = await check();
      if (ready) return ready;
    } catch (e) {
      if (e?.code !== 'ENOENT' && !(e instanceof TypeError)) throw e;
    }
    await delay(200);
  }
  throw Error('Local test server readiness timeout');
}
const choice = process.argv[2] ?? 'all';
if (!['all', 'portfolio', 'commerce'].includes(choice))
  throw Error('Use all, portfolio or commerce');
try {
  for (const port of [48181, 48182, 48183, 48184]) await assertFreePort(port);
  await run('pnpm', ['build:api']);
  await run('pnpm', [
    '--filter',
    '@bidplace/mobile',
    'run',
    'build:api-client',
  ]);
  await run('pnpm', ['--filter', '@bidplace/design-tokens', 'build']);
  await run(
    'pnpm',
    [
      'exec',
      'expo',
      'export',
      '--platform',
      'web',
      '--output-dir',
      join(scratch, 'web'),
    ],
    { CI: '1', NODE_ENV: 'production' },
    mobile,
  );
  const web = start(
    process.execPath,
    ['e2e/commerce-web-server.mjs'],
    { BIDPLACE_BROWSER_WEB_ROOT: join(scratch, 'web') },
    mobile,
  );
  await waitReady(async () => (await fetch('http://127.0.0.1:48181')).ok, web);
  const proxy = start(
    process.execPath,
    ['e2e/support/auth-cookie-proxy.mjs'],
    {
      AUTH_COOKIE_PROXY_UPSTREAM: 'http://127.0.0.1:48184',
      AUTH_COOKIE_PROXY_PORT: '48182',
      AUTH_COOKIE_PROXY_CONTROL_PORT: '48183',
    },
    mobile,
  );
  for (const scope of choice === 'all' ? ['portfolio', 'commerce'] : [choice]) {
    const harness = join(scratch, scope),
      evidence = join(harness, 'evidence');
    await mkdir(evidence, { recursive: true });
    const api = start(
      'pnpm',
      [
        '--filter',
        '@bidplace/api',
        'exec',
        'vitest',
        'run',
        '--config',
        'vitest.browser.auth.config.ts',
      ],
      {
        INTEGRATION_DATABASE_URL: target.toString(),
        BIDPLACE_BROWSER_HARNESS_DIR: harness,
        BIDPLACE_BROWSER_HARNESS_SCOPE: scope,
      },
    );
    activeApi = api.child;
    try {
      const ready = await waitReady(
        async () =>
          JSON.parse(await readFile(join(harness, 'ready.json'), 'utf8')),
        api,
      );
      await waitReady(
        async () => (await fetch('http://127.0.0.1:48182/api/health/ready')).ok,
        proxy,
      );
      const files =
        scope === 'commerce'
          ? ['commerce-wave3-admin-live.spec.ts', 'commerce-wave3-live.spec.ts']
          : [
              '00-seeded-demo.spec.ts',
              'admin-analytics.spec.ts',
              'auth-wave1-live.spec.ts',
              'portfolio-wave2-live.spec.ts',
            ];
      await run(
        'pnpm',
        [
          'exec',
          'playwright',
          'test',
          '--config=playwright.auth-abuse.config.ts',
          ...files,
          '--reporter=line',
          '--output=' + join(evidence, 'results'),
        ],
        {
          E2E_DATABASE_URL: ready.databaseUrl,
          E2E_TEST_EMAIL_FILE: ready.mailbox,
          E2E_EVIDENCE_DIR: evidence,
          E2E_WEB_BASE_URL: 'http://127.0.0.1:48181',
          E2E_API_BASE_URL: 'http://127.0.0.1:48182',
          E2E_AUTH_COOKIE_PROXY_PORT: '48182',
          E2E_AUTH_COOKIE_PROXY_CONTROL_PORT: '48183',
          E2E_COMMERCE_FIXTURE_FILE: join(harness, 'commerce-fixture.json'),
        },
        mobile,
      );
    } finally {
      if (scope === 'commerce') {
        const results = join(evidence, 'results');
        await cp(results, screenDir, {
          recursive: true,
          filter: (source) =>
            !source.split('/').at(-1)?.includes('.') ||
            [
              'confirmed-price.png',
              'completed-receipt.png',
              'auction-leading.png',
            ].includes(source.split('/').at(-1)),
        }).catch((e) => {
          if (e.code !== 'ENOENT') throw e;
        });
        console.info('Synthetic commerce screenshots: ' + screenDir);
      }
      await writeFile(join(harness, 'stop'), '');
      const result = await Promise.race([
        api.exit,
        delay(8000, 'timeout', { ref: false }),
      ]);
      activeApi = undefined;
      if (result !== 0) {
        stop(api.child);
        throw Error('API harness did not clean up successfully');
      }
    }
  }
} finally {
  for (const child of children) stop(child);
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
  // Mail, synthetic passwords, session captures and fixture files never become CI artifacts.
  await rm(scratch, { recursive: true, force: true });
}
