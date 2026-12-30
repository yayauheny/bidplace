import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../../..');

test('Verify retains general pull request coverage and release branch pushes', async () => {
  const workflow = await readFile(
    resolve(root, '.github/workflows/verify.yml'),
    'utf8',
  );
  // Feature pushes are checked via PR only: one change must not trigger two runs.
  assert.match(workflow, /pull_request:\s*\n\s*types: \[opened, synchronize, reopened, ready_for_review, converted_to_draft\]/);
  const pushBranches = workflow.match(/  push:\s*\n    branches:\s*\n((?:      - [^\n]+\n)+)/)?.[1]
    .trim().split('\n').map((line) => line.trim().slice(2));
  assert.deepEqual(pushBranches, ['main']);
  assert.doesNotMatch(workflow, /- 'fix\/\*\*'/);
  assert.doesNotMatch(workflow, /- 'feat\/\*\*'/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /Fast checks for draft PR/);
  assert.match(workflow, /Work editor regression tests for draft PR/);
  assert.match(workflow, /github\.event\.pull_request\.draft == true/);
  assert.match(workflow, /github\.event\.pull_request\.draft == false/);
  assert.match(workflow, /run: pnpm verify/);
  assert.match(workflow, /cancel-in-progress: true/);
});

test('auth CI selectors cover the migrated suites and use an explicit isolated database', async () => {
  const workflow = await readFile(resolve(root, '.github/workflows/verify.yml'), 'utf8');
  const release = await readFile(resolve(root, '.github/workflows/portfolio-release-gate.yml'), 'utf8');
  for (const config of [workflow, release]) {
    assert.match(config, /INTEGRATION_DATABASE_URL: postgresql:\/\/auction:auction@(?:127\.0\.0\.1|localhost):5432\/bidplace_integration\?schema=public/);
    assert.doesNotMatch(config, /AUTH_ABUSE_TEST_DATABASE_URL|bidplace_auth_abuse_test/);
  }
  for (const file of [
    'test/integration/auth-abuse.integration.spec.ts',
    'test/integration/rate-limit.integration.spec.ts',
    'test/integration/identity-http-wave1.integration.spec.ts',
    'test/integration/identity-recovery-wave1.integration.spec.ts',
  ]) {
    assert.ok(workflow.includes(file), `Missing auth CI selector: ${file}`);
    await readFile(resolve(root, 'apps/api', file));
  }
  assert.doesNotMatch(workflow, /src\/auth\/.*\.spec\.ts|(?:auth-transport|social-auth|password-reset)\.integration\.spec\.ts/);
  assert.doesNotMatch(workflow, /test\/manual\/identity-browser-harness\.spec\.ts/);
  const authStep = workflow.split('      - name: Auth regression tests for draft PR')[1]?.split('      - name: ')[0];
  assert.ok(authStep);
  assert.match(authStep, /if: github\.event_name == 'pull_request' && github\.event\.pull_request\.draft == true\s*\n/);
  assert.doesNotMatch(authStep, /head_ref/);
  for (const selector of ['test/unit/auth', 'test/unit/antifraud', 'test/unit/core/config', 'test/unit/features/auth',
    'auth-provider-logout.spec.ts', 'auth-provider-refresh.spec.ts', 'unauthorized-session-recovery.spec.ts', 'browser-history-guard.spec.ts'])
    assert.ok(authStep.includes(selector), `Missing auth regression selector: ${selector}`);
});

test('work editor CI selects actual current API suites and the current mobile editor', async () => {
  const workflow = await readFile(resolve(root, '.github/workflows/verify.yml'), 'utf8');
  for (const file of [
    'test/integration/runtime-wave2.integration.spec.ts',
    'test/integration/internal-tick.integration.spec.ts',
    'test/integration/mvp-media.integration.spec.ts',
    'test/integration/catalog-drafts.integration.spec.ts',
    'test/integration/seed-contract.integration.spec.ts',
    'test/integration/admin-moderation-pagination.integration.spec.ts',
    'test/integration/admin-user-emergency.integration.spec.ts',
    'test/integration/uuid-params.integration.spec.ts',
    'test/unit/seller-capability.spec.ts',
  ]) {
    assert.ok(workflow.includes(file), `Missing current API test: ${file}`);
    await readFile(resolve(root, 'apps/api', file));
  }
  for (const directory of ['test/unit/images', 'test/unit/core/media']) {
    assert.ok(workflow.includes(directory));
  }
  assert.match(workflow, /test\/unit\/features\/sellers/);
  for (const file of [
    'test/unit/features/products/portfolio-catalog-hooks.spec.ts',
    'test/unit/features/account/cabinet-visibility.spec.ts',
    'test/unit/features/search/search-panes.spec.ts',
    'test/unit/lib/category-query.spec.tsx',
  ]) {
    assert.ok(workflow.includes(file), `Missing current mobile test: ${file}`);
    await readFile(resolve(root, 'apps/mobile', file));
  }
  assert.doesNotMatch(workflow, /src\/images\/images\.service\.spec\.ts|product-catalog-term-sheet\.spec\.ts|product-draft-save-race\.spec\.ts|AdminWorkCatalogProposals\.spec\.ts/);
});

test('draft CI exercises current commerce checks from the separate test tree', async () => {
  const workflow = await readFile(resolve(root, '.github/workflows/verify.yml'), 'utf8');
  const step = workflow.split('      - name: Commerce regression tests for draft PR')[1]?.split('      - name: ')[0];
  assert.ok(step);
  assert.match(step, /github\.event\.pull_request\.draft == true/);
  assert.match(step, /test\/unit\/commerce/);
  assert.match(step, /test\/unit\/features\/commerce/);
  for (const file of ['commerce-bids', 'commerce-races', 'commerce-orders']) {
    const selector = `test/integration/${file}.integration.spec.ts`;
    assert.ok(step.includes(selector));
    await readFile(resolve(root, 'apps/api', selector));
  }
  assert.doesNotMatch(workflow, /src\/features\/(?:auth|sellers|admin)\s/);
});

test('manual production deploy accepts main and configures the same Workers CI branch', async () => {
  const workflow = await readFile(resolve(root, '.github/workflows/production-deploy.yml'), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /if \[ "\$GITHUB_REF" != "refs\/heads\/main" \]/);
  assert.match(workflow, /Production deploy requires main/);
  assert.match(workflow, /WORKERS_CI_BRANCH: main/);
  assert.doesNotMatch(workflow, /portfolio-mvp-release/);
  assert.match(workflow, /for name in \("SESSION_SECRET", "OTP_HASH_SECRET", "INTERNAL_TICK_SECRET"\):\s*\n\s*if len\(os\.environ\[name\]\) < 32:/);
});

test('browser workflow remains manual-only and retains sharded Chromium coverage', async () => {
  const workflow = await readFile(
    resolve(root, '.github/workflows/browser-e2e.yml'),
    'utf8',
  );
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /pull_request:/);
  assert.doesNotMatch(workflow, /push:/);
  assert.match(workflow, /--project=chromium/);
  assert.match(workflow, /shard: \[1, 2, 3, 4\]/);
  assert.match(workflow, /--shard=\$\{\{ matrix\.shard \}\}\/4/);
  assert.match(workflow, /name: chromium-e2e-shard-\$\{\{ matrix\.shard \}\}/);
  assert.match(workflow, /timeout-minutes: 30/);
});

test('manual release gate verifies before preparing a separate E2E database', async () => {
  const workflow = await readFile(
    resolve(root, '.github/workflows/portfolio-release-gate.yml'),
    'utf8',
  );
  assert.match(workflow, /POSTGRES_DB: bidplace_integration/);
  assert.match(
    workflow,
    /DATABASE_URL: postgresql:\/\/auction:auction@localhost:5432\/bidplace_integration\?schema=public/,
  );
  assert.match(
    workflow,
    /E2E_DATABASE_URL: postgresql:\/\/auction:auction@localhost:55434\/bidplace_e2e\?schema=public/,
  );
  assert.ok(
    workflow.indexOf('run: pnpm verify') < workflow.indexOf('test:e2e-fence'),
  );
  assert.match(workflow, /browser: \[chromium, webkit\]/);
  assert.match(workflow, /shard: \[1, 2, 3, 4\]/);
  assert.match(workflow, /needs: verify/);
  assert.match(workflow, /--shard=\$\{\{ matrix\.shard \}\}\/4/);
  assert.match(
    workflow,
    /name: \$\{\{ matrix\.browser \}\}-release-gate-shard-\$\{\{ matrix\.shard \}\}/,
  );
  assert.equal((workflow.match(/timeout-minutes: 30/g) ?? []).length, 2);
});

test('manual browser checks and release gate run the same current journeys on the caller SHA', async () => {
  const name = 'current-journeys.yml';
  for (const caller of ['browser-e2e.yml', 'portfolio-release-gate.yml']) {
    const source = await readFile(resolve(root, '.github/workflows', caller), 'utf8');
    assert.ok(source.includes(`uses: ./.github/workflows/${name}`), caller);
  }
  const job = await readFile(resolve(root, '.github/workflows', name), 'utf8');
  assert.match(job, /workflow_call:/);
  assert.match(job, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(job, /run: pnpm test:browser:current/);
  assert.match(job, /playwright test --config=e2e\/photo-harness\/playwright\.config\.cjs/);
  assert.match(job, /127\.0\.0\.1:55434\/bidplace_browser_test/);
});

test('all database-backed Playwright configs build before prepare', async () => {
  const configPaths = [
    'apps/mobile/playwright.config.ts',
    'apps/mobile/playwright.stabilization.config.ts',
  ];
  for (const configPath of configPaths) {
    const config = await readFile(resolve(root, configPath), 'utf8');
    const buildIndex = config.indexOf(
      'corepack pnpm build:api',
    );
    const prepareIndex = config.indexOf('node apps/mobile/e2e/prepare.mjs');
    assert.ok(
      buildIndex >= 0,
      `${configPath} must build API workspace dependencies`,
    );
    assert.ok(
      prepareIndex > buildIndex,
      `${configPath} must prepare after build`,
    );
  }
});

test('all database-backed Playwright configs build design tokens before Expo', async () => {
  const configPaths = [
    'apps/mobile/playwright.config.ts',
    'apps/mobile/playwright.stabilization.config.ts',
  ];
  for (const configPath of configPaths) {
    const config = await readFile(resolve(root, configPath), 'utf8');
    const tokenBuildIndex = config.indexOf(
      'corepack pnpm --filter @bidplace/design-tokens build',
    );
    const expoIndex = config.indexOf(
      'corepack pnpm --filter @bidplace/mobile exec expo start --web',
    );
    assert.ok(tokenBuildIndex >= 0, `${configPath} must build design tokens`);
    assert.ok(
      expoIndex > tokenBuildIndex,
      `${configPath} must build tokens before Expo`,
    );
  }
});
