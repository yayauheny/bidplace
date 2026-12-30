# Isolated browser suites

`auth-abuse.spec.ts` is owned by `playwright.auth-abuse.config.ts`, not by `test:e2e` or `test:e2e:stabilization`. For those commands set `E2E_DATABASE_URL` explicitly to the disposable `bidplace_e2e` database on an isolated loopback port other than 5432 (CI uses 55434). The suite resets its public schema, seeds one approved author and published work with real local image bytes for every shard, and starts its own loopback API and web server; it never reuses a running stack. Never point it at a shared DB. They do not start the cookie proxy and they do not run the auth-abuse browser file.

For the default and stabilization suites, `local-api.mjs` creates the existing synthetic portfolio legal pack in a temporary directory after the disposable DB guard. Only the test process's packaged legal reads are redirected; the real server verifies the edition, digest and consent, and no legal source or build artifact is changed. Release still requires an actual published pack.

The dedicated config does not generate Prisma, read an env file, reset a database, or start servers. The caller creates a fresh database and starts the processes below.

## Caller-owned database

Use a loopback Postgres on a port other than 5432. The database name must be a task database (`bidplace_e2e`, `bidplace`, and the Postgres maintenance databases are rejected). The URL schema must match `auth_browser_<nonce>`.

Create that empty schema yourself. Then, as a separate step, apply the repository's current Prisma baseline to that newly created schema only, using its own `DATABASE_URL`. This suite does not migrate. Do not apply those migrations to an existing shared database, and do not start the API against a schema that has not received them.

## Processes

1. Build the API and the mobile web bundle before starting them.
2. Start the API from a working directory that is not the repo root, with `BIDPLACE_ENV_FILE` set to a path that does not exist. The caller owns bootstrap and must keep every listen address on loopback (this README does not start servers; production `main` may bind all interfaces by default, so use a caller harness that binds `127.0.0.1` and verify health on loopback only).

   Required process environment (names only; values are caller-chosen local test data, not committed secrets):

   - `NODE_ENV=test`, `APP_ENV=local`
   - `DATABASE_URL` — task URL from [Caller-owned database](#caller-owned-database)
   - `API_PORT` — loopback port the API listens on
   - `SESSION_SECRET`, `OTP_HASH_SECRET` — synthetic local test secrets (caller-supplied strings; do not reuse production material)
   - `CORS_ORIGIN` — must match the Expo web origin (for example `http://127.0.0.1:<expo-port>`)
   - `TEST_EMAIL_FILE` — same absolute path you pass as `E2E_TEST_EMAIL_FILE` below (not `e2e/.email.jsonl`)
   - `TEST_EMAIL_BYPASS=false` — verification bypass must stay off for this suite (real OTP/verification flow; `true` would skip the verified gate)
   - `PASSWORD_RESET_URL_BASE` — same origin as the web app (for example the Expo loopback origin)
   - `TURNSTILE_VERIFIER=test`, `TURNSTILE_HOSTNAME=localhost`
   - `TRUST_PROXY=true` — the loopback cookie proxy forwards a distinct synthetic client IP for each test. Keep this IP stable within the scenario so production rate limits remain active without sharing buckets across unrelated tests.

   Starting the API does not migrate; apply the current baseline only to the fresh owned schema in the separate step above. Do not migrate existing shared local databases.

3. Start the cookie proxy with Node, binding only through the script:

```sh
AUTH_COOKIE_PROXY_UPSTREAM=http://127.0.0.1:<api-port> \
AUTH_COOKIE_PROXY_PORT=<proxy-port> \
AUTH_COOKIE_PROXY_CONTROL_PORT=<control-port> \
node apps/mobile/e2e/support/auth-cookie-proxy.mjs
```

The upstream must be loopback and must include a port. The two listen ports must be distinct. The proxy listens on `127.0.0.1`.

4. Start Expo web with `EXPO_NO_DOTENV=1`, `EXPO_PUBLIC_API_URL` pointed at the proxy origin, and `EXPO_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` (Cloudflare's public always-pass widget test key). Clear the Metro cache when changing these public build inputs (`--clear` for Expo start or export); a reused bundle can still target a previous proxy port. For a static export, serve the newly exported directory.

## Repeat

From `apps/mobile`, with the servers already listening:

```sh
E2E_WEB_BASE_URL=http://127.0.0.1:<expo-port> \
E2E_API_BASE_URL=http://127.0.0.1:<proxy-port> \
E2E_DATABASE_URL='postgresql://<role>@127.0.0.1:<db-port>/<task-db>?schema=auth_browser_<nonce>' \
E2E_TEST_EMAIL_FILE=<absolute-mail-file> \
E2E_EVIDENCE_DIR=<absolute-evidence-dir> \
E2E_AUTH_COOKIE_PROXY_PORT=<proxy-port> \
E2E_AUTH_COOKIE_PROXY_CONTROL_PORT=<control-port> \
EXPO_NO_DOTENV=1 \
./node_modules/.bin/playwright test --config=playwright.auth-abuse.config.ts
```

`E2E_API_BASE_URL` must use the proxy listen port. The mail file must not be `e2e/.email.jsonl`. The same command is `pnpm test:e2e:auth-abuse` inside `apps/mobile`.

The proxy wire tests do not need those servers:

```sh
node --test e2e/support/auth-cookie-proxy.unit.mjs
```

## Current portfolio flow (real AppModule)

`portfolio-wave2-live.spec.ts` uses the same dedicated Playwright config without any mocked business HTTP responses. The manual server creates and migrates a fresh isolated schema, seeds the synthetic moderator, uses local media storage and a test mailbox, and runs the real legal loader on disposable, synthetic editions. It never uses the production environment or providers. Start it from the repository root with Node 22:

```sh
export BIDPLACE_BROWSER_HARNESS_DIR="$(mktemp -d)"
export BIDPLACE_BROWSER_HARNESS_SCOPE=portfolio
# Set INTEGRATION_DATABASE_URL to your isolated loopback task Postgres on a non-default port.
NODE_ENV=test pnpm --filter @bidplace/api exec vitest run --config vitest.browser.auth.config.ts
```

Keep this terminal open. After the harness writes `ready.json`, use its `databaseUrl` and `mailbox` as the dedicated suite's `E2E_DATABASE_URL` and `E2E_TEST_EMAIL_FILE`. API listens only on `127.0.0.1:48184`; use port 48182 for the cookie proxy, 48183 for its control port, and 48181 for the web origin. Set `EXPO_PUBLIC_APP_ENV=local`, the proxy URL and public test widget key when building or starting Expo, as above. Run separately from `apps/mobile`:

```sh
pnpm test:e2e:current
```

The explicit current gate runs `auth-wave1-live.spec.ts` and `portfolio-wave2-live.spec.ts` in Chromium and WebKit through the same actual AppModule. It verifies real identity/recovery, then registers an author, saves and reopens profile and work drafts, uploads images, preserves unsaved text during a concurrent version change, returns and reapproves the same work, verifies guest search/history/media, then hides it and bans the test account. It checks private reads and retired media URLs remain inaccessible. The portfolio harness disables the periodic timer only for this test process; the browser test invokes the real authenticated internal tick endpoint after approval and verifies that pending media is private until that tick succeeds. To stop the harness and clean its owned schema, create `stop` in `BIDPLACE_BROWSER_HARNESS_DIR`. Keep the test mailbox and ready file private and remove the disposable directory afterwards.

## Current release journeys (PostgreSQL 16, Chromium and WebKit)

With dependencies and both Playwright browsers installed, run from the repository root:

```sh
# Name an explicitly disposable, loopback-only PG database on a non-default port.
export INTEGRATION_DATABASE_URL='postgresql://test:test@127.0.0.1:55434/bidplace_browser_test'
pnpm test:browser:current
```

The runner builds shared packages and one static web bundle with no dotenv, binds the web/API/proxy to loopback, and runs two isolated suites: identity/portfolio, then commerce. The second fixture enables both sale modes and provides synthetic deal terms; the first has neither. Each browser authenticates through the real API. Coverage includes first-time acceptance, listing a fixed-price work, binding a purchase to the displayed amount, closing an auction through the guarded tick, participant-only receipt/media reads, and outcome/relisting actions. Only the auction clock is advanced in SQL, never the result. `pnpm test:browser:current commerce` runs the commerce suite alone. The DB may exist but each run owns and removes a new random schema and its storage. Four loopback ports (48181–48184) must be free. No external service, real user, production legal pack or production credentials are used. Synthetic mail and fixtures are removed after the run. The manual Browser E2E CI workflow also runs this gate and keeps the separate visual suites.

## Photo pixel checks (Chromium and WebKit)

The photo harness starts its own Expo routing root on loopback port 8182, without
an API or database. It is intentionally excluded from the normal application
suite: the file picker and diagnostic preview are not production routes. After
building the mobile workspace dependencies, run:

```sh
pnpm --filter @bidplace/mobile exec playwright test --config=e2e/photo-harness/playwright.config.cjs
```

The current work-photo contract prepares the edited pixels before upload; opening
a saved photo uses those pixels, not old crop coordinates. The independent
original-file canvas reference checks crop bounds, orientation, the rendered
preview and no-change reopening. The shared current-journeys CI job runs all
41 scenarios in each browser.

Legacy immutable product/author revisions and editable taxonomies are not part of this MVP. Their meaningful user guarantees now belong to the live portfolio journey (stale edits, gallery/story retention, moderation return/resubmit) and media/commerce HTTP integration suites (private vs public variants, owner isolation, publication retries and visibility after withdrawal). Retained coverage is split by behavior rather than by the old table or DTO name:

- Auction poll cadence/visibility, action guards and uncertain submissions: mobile `use-lot`, `use-lot-actions` and trade-recovery unit suites plus the real buyer/seller path.
- Old seller/admin revision and editable attribute proposals: the current portfolio live journey and draft/editor suites check return/resubmit, preservation of gallery/story, and free-form material/technique. Rankings, suggestion queues and legacy revisions are intentionally out of scope.
- Work sharing and receipts: `work-share-export.spec.ts` renders all four JPEG sizes and checks the public link; `commerce-wave3-live.spec.ts` checks the private receipt separately.
- Standalone visual/keyboard/animation and media fault suites remain separate. Current journeys do not stand in for the entire visual matrix. The deferred curated Home opening is historical design evidence only (MVP RFC §5); current Home tests cover the strict `newWorks/newAuthors` contract, responsive cards, loading/empty/error states, keyboard navigation and retained image/backdrop effects.
