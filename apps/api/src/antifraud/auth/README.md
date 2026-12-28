# Authentication admission (MVP)

`AuthAbuseService` is the only email challenge and abuse-policy owner. The
identity handlers pass a server-selected purpose and binding; they do not issue
codes or send SMTP themselves. `auth-abuse.policy.ts` reads the typed validated
server ENV snapshot. Coarse HTTP guards only bound expensive hash/provider work.

## Proof and delivery semantics

* Every admitted request reserves an immutable `auth_challenges` row for
  `(purpose, lastRequestKey)` before SMTP. Check replay before CAPTCHA, then
  recheck it in the reservation transaction. A key with different email/binding
  conflicts. Exactly one process holds the raw generated proof and may send it.
  The row stores only HMAC-SHA256, not a raw code/token; the code is bound to the
  row ID, purpose, subject and server-side flow. Reset tokens use 32 random bytes.
* `UNKNOWN` means sending may or may not have happened (including restart after
  reservation). It is never automatically retried and spends budget once. A
  definite SMTP rejection is `REJECTED`; accepted transport is `ACCEPTED`, not
  proof of inbox delivery. SMTP and Turnstile run outside transactions.
* Login/recovery return neutral state for known/unknown addresses. Unknown
  addresses consume address/IP admission and receive a synthetic proof row but
  no SMTP; they cannot verify/consume. Known users must still be active and own
  the same email when consuming. Current email verification is bound to owner.
* `verifyChallenge` records `verifiedAt`; successful same-proof repeats are safe
  before consume. Each separate invalid submission spends one attempt. On a lost
  response, read state rather than automatically retry an invalid verification.
  `consumeVerifiedChallenge(tx, …)` / `consumePasswordReset(tx, …)` atomically
  consume inside the caller's final identity write transaction. `assert*` methods
  are preflight only. Never grant a session based solely on a client or browser
  claim. New proofs replace the previous active code in their specific flow. Account logout/session-version change, password reset, email correction and administrative revocation must revoke outstanding account-bound proofs in the same transaction with `revokeAccountChallenges`.
* Expired proofs cannot authenticate. Issuance keys are retained for 48 hours
  after expiry for bounded replay, then the existing tick removes them in batches.

## Counters and locks

One short PostgreSQL transaction-level advisory lock serializes multi-counter
checks and issuance/verify/consume. Acquire it before any related user/challenge
row lock (after the trade/publication gate if needed); do not acquire a trade
gate after it. Auth proof consume is a single-use update in the caller's tx.

Mail cost caps use UTC calendar day/month; every real transport attempt,
including unknown/rejected transport results, spends one slot. Address/IP
admission uses durable 24-hour/1-hour windows. Resend spacing and OTP failures
are scoped to normalized email + purpose, or owner + purpose for existing-email
verification, not browser ID; new sessions or resend cannot reset them. A short
OTP pause is bounded to that scenario, and a password pause to the email/IP
pair. Email-wide password failures can require CAPTCHA, never block all login
methods. Existing valid OTP, password and OAuth remain independent of mail budget.
Auth policy counters store HMAC scope keys and the generic HTTP limiter stores hashed subjects (never raw addresses in key/logs), persist across
restart, and are pruned only once expired and no longer blocked.

The hard budget counts reserved attempts, conservatively including a process
crash before sending. This trades an occasional lost slot for no duplicate
email. Admission refusals (cooldown/quota/CAPTCHA) do not create an issuance row or claim SMTP was sent. A neutral login/recovery response can therefore describe a refusal: read the server deadlines and retry deliberately. The same key may be admitted once later after the refusal; a committed issuance can never send twice. Address/IP admission uses fixed windows anchored to first admitted request, not exact rolling history. There is no separate auth operation ledger, background mail retry queue,
fraud scoring table, or OTP bypass in runtime. Local tests use synthetic mail,
real proof verification, and an isolated PostgreSQL schema. No actual SMTP is
called by tests. Config changes take effect after restart, and invalid or unsafe
limits fail startup. See `.env.example` and `docs/ops/ENVIRONMENT.md`.
