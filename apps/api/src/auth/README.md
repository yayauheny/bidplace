# Identity and session security

This module owns account authentication, current-user reads and legal acceptance. The
[auth abuse module](../antifraud/auth/README.md) owns email proof issuance, verification,
mail admission and durable limits. The account flow must never trust an email, provider
identity or legal version supplied by the browser without matching server-side evidence.

## Proof and account creation

- Registration verifies a browser-bound `REGISTER_EMAIL` challenge before creating an
  account. The same database transaction consumes the proof, creates the user and writes
  the immutable agreement, privacy notice, data consent and age-confirmation evidence.
  The legal version is the digest of the complete published document pack, not a constant.
- OAuth state, nonce and PKCE verifier are short-lived challenge data. The signed server
  session holds only a typed, expiring flow continuation. A verified provider subject can
  sign in an already linked account; matching email alone never attaches an identity.
  Explicit linking requires a current, recently authenticated, email-verified account.
  New identities are persisted only with successful account creation or explicit linking.
- Portfolio legal documents do not authorize commerce. The trade rules guard fails closed
  until a complete matching commerce edition is actually published and accepted.

## Sessions and concurrency

- Authentication rechecks current account status and `sessionVersion`. Identity changes
  affecting trade eligibility take the shared trade mutation gate first, then the short
  auth-abuse lock when needed. Logout, reset and email correction revoke outstanding
  account-bound proofs with the corresponding account update. No SMTP or OIDC network
  request runs while these transaction locks are held.
- A dedicated bounded PostgreSQL pool acquires a transaction-scoped lease per session;
  the session store has its own pool. This works with transaction-pooled PostgreSQL and
  avoids starving the store under concurrent requests. Reload and persist through the
  express-session methods under the lease. Once a mail continuation is persisted, an
  existing browser's slow mail response must not reissue its old session cookie.
- If the first durable ready-state save fails after proof consumption, the browser requests
  a fresh code under the normal cooldown. There is deliberately no verification replay
  ledger. If only final session rotation/save fails, the same browser can resume an already
  stored ready continuation; its exact account/version and flow binding are rechecked.
  The consumed raw code is not accepted as a reusable credential.

## Local verification

Run from the repository root. Integration tests require an explicitly isolated PostgreSQL
**test database** (never staging/production), with the built Prisma client available. They
migrate and clean disposable schemas; signed OIDC uses a loopback test provider only.

```sh
pnpm --filter @bidplace/api exec vitest run test/unit/auth
INTEGRATION_DATABASE_URL='<local-test-db-url>' pnpm --filter @bidplace/api test:integration \
  test/integration/identity-http-wave1.integration.spec.ts \
  test/integration/identity-recovery-wave1.integration.spec.ts
```

For browser acceptance, explicitly run `vitest.browser.auth.config.ts` with a fresh
`BIDPLACE_BROWSER_HARNESS_DIR`, local test DB URL and `NODE_ENV=test`. It starts the real
identity modules on loopback `48184`, reads a synthetic legal edition, writes synthetic
mail to the private test mailbox and deletes the temporary schema when `stop` is created
in that directory. It does not enable actual provider accounts, SMTP or commerce.
