import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { runStagingSmoke } from '../staging-smoke.mjs';

const script = resolve(import.meta.dirname, '../staging-smoke.mjs');
const api = 'https://api.example.invalid';
const web = 'https://web.example.invalid';

function stagedSmoke(fixture = {}) {
  const { apiBase = api, webBase = web, apiStatus = 200, apiType = 'application/json',
    apiBody = '{}', webStatus = 200, webType = 'text/html', webLocation, networkError = false } = fixture;
  const program = `
    process.argv[1] = ${JSON.stringify(script)};
    const fixture = ${JSON.stringify({ apiStatus, apiType, apiBody, webStatus, webType, webLocation, networkError })};
    globalThis.fetch = async (target) => {
      if (fixture.networkError) throw new Error('network error with canary-secret');
      const url = new URL(target);
      if (url.hostname === 'api.example.invalid') return new Response(fixture.apiBody, {
        status: fixture.apiStatus, headers: { 'Content-Type': fixture.apiType },
      });
      if (url.hostname !== 'web.example.invalid') throw new Error('unexpected external fetch');
      return new Response('SPA', { status: fixture.webStatus, headers: {
        'Content-Type': fixture.webType, ...(fixture.webLocation ? { Location: fixture.webLocation } : {}),
      } });
    };
    await import(${JSON.stringify(pathToFileURL(script).href)});
  `;
  return spawnSync(process.execPath, ['--input-type=module', '-e', program], {
    encoding: 'utf8',
    env: { STAGING_API_URL: apiBase, STAGING_WEB_URL: webBase },
  });
}

test('staging smoke validates every expected API and SPA path', async () => {
  const expectedApi = ['/api/health', '/api/health/ready', '/api/portfolio/home', '/api/works', '/api/authors'];
  const expectedWeb = ['/', '/login', '/works', '/authors', '/profile', '/cabinet'];
  const calls = [];
  const observed = await runStagingSmoke({
    apiBaseUrl: api, webBaseUrl: web,
    fetchImpl: async (target, options) => {
      calls.push(target.href);
      assert.equal(options.redirect, 'manual');
      return target.origin === api ? Response.json({}) :
        new Response('<html>SPA</html>', { headers: { 'Content-Type': 'text/html' } });
    },
  });
  assert.deepEqual(observed, { status: 'ok', apiPaths: expectedApi, webPaths: expectedWeb });
  assert.deepEqual(calls, [
    ...expectedApi.map((path) => api + path),
    ...expectedWeb.map((path) => web + path),
  ]);
  const result = stagedSmoke();
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'ok');
  assert.deepEqual(report.apiPaths, expectedApi);
  assert.deepEqual(report.webPaths, expectedWeb);
  assert.equal(stagedSmoke({ webStatus: 302, webLocation: '/login' }).status, 0);
});

test('staging smoke rejects false-green responses and does not echo an unsafe base', () => {
  const falseGreen = [];
  for (const [label, fixture] of [
    ['HTML API', { apiType: 'text/html', apiBody: '<html>SPA</html>' }],
    ['malformed JSON', { apiBody: '{broken' }],
    ['non-object JSON', { apiBody: '"SPA"' }],
    ['array API', { apiBody: '[]' }],
    ['web JSON', { webType: 'application/json' }],
    ['web 401', { webStatus: 401 }],
    ['web 403', { webStatus: 403 }],
    ['off-site redirect', { webStatus: 302, webLocation: 'https://external.example.invalid/login' }],
    ['redirect credentials', { webStatus: 302, webLocation: 'https://canary-user:canary-secret@web.example.invalid/login' }],
    ['missing redirect target', { webStatus: 302 }],
    ['base credentials', { apiBase: 'https://canary-user:canary-secret@api.example.invalid' }],
    ['base query', { webBase: 'https://web.example.invalid/?token=canary-secret' }],
    ['base fragment', { webBase: 'https://web.example.invalid/#canary-secret' }],
    ['transport failure', { networkError: true }],
  ]) {
    const result = stagedSmoke(fixture);
    if (result.status === 0) falseGreen.push(label);
    assert.doesNotMatch(result.stdout + result.stderr, /canary-secret|canary-user/);
  }
  assert.deepEqual(falseGreen, []);
});
