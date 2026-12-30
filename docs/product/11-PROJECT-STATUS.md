# bidplace — текущий статус проекта


Текущий контракт: [MVP-BASELINE](../launch/MVP-BASELINE.md), [COMMERCE](../launch/COMMERCE.md),
[план запуска](../launch/README.md). Прежние записи о реализации и проверках ниже
сохранены как история до DB-first, не подтверждение новой схемы или green сборки.

## 2026-12-31 — Original story editor browser acceptance restored

**Implemented:** the last historical dedicated scenario now starts from actual
owned Work uploads. It retains the full touch, mouse and keyboard menu hit-area
checks, textarea/caret/focus and responsive sizes, block identity/reordering,
Tab sequence, short-screen fixed actions, and image description. The actual
story chooser and STORY_PHOTO upload preserve typing during the held request;
the next exact CAS contains the typed text and private image reference.
Chromium and WebKit passed the complete long scenario (2/2). The independent
photo-status/story-controls scenario passed its 2/2 regression recheck after
the runtime correction. Together the original eight dedicated cases and the
new held-failure/retry scenario have individual passing evidence in both
engines; a single exact integrated 18-case run remains pending.

## 2026-12-31 — DEC-151 local story text during a photo upload

**Implemented:** the actual owned story-photo upload permits only local text
and alt-text editing; block structure, navigation, persistence and conflicting
writes remain locked. The virtual first paragraph can materialize once. A failed
upload retains the entered text and original idempotency key/version; retry uses
that same intent. A confirmed upload rebases the local snapshot only when its
mutation version agrees with the fresh read and newest known cache; a competing
edit keeps the original recoverable text and version, and exposes the existing
conflict flow. Focus/session retirement cannot reopen the old upload's text
permission. Both Chromium/WebKit reproduced the read-only regression, then
passed the real held failure/retry, local storage, navigation guard, one exact
post-release CAS and foreign private-asset denial (2/2). The focused editor,
story and draft-restore unit files passed 38/38; no external media provider was
used. Full exact integrated dedicated and default gates remain to run.

## 2026-12-31 — Work gallery indicator and motion browser contracts

**Implemented:** a real horizontal gallery scroll now updates the selected
photo on web via the existing ScrollView owner; native momentum handling and
PREVIEW/FULL loading boundaries are unchanged. Strict public Work/author test
fixtures preserve the gallery, sticky dock, persistent actions and tab reveal.
The current DEC-128 muted Back frame is 42px; Share remains 48px, and the
20/12 insets and 80/26 action/tab geometry remain exact. The compact Creator
share sheet closes with Escape and returns focus. Real horizontal forward and
reverse, resized-gallery arrow clicks, and all 36 selected Chromium/WebKit
scenarios passed; 10 focused unit cases passed. The wider matrix remains under
verification; no physical native-device acceptance claimed.

## 2026-12-31 — Dedicated photo editor, gesture and private-read contracts

**Implemented:** five more historical media browser cases now drive the real
bound Work author API and current single-photo editor. Work preparation failure
retains its rotation for the exact replacement CAS; avatar preparation retains
its editor after explicit withdrawal of the synthetic approved profile. The
picker/cancel and ten-photo maximum, order-failure/retry and primary deletion
check exact committed asset IDs and versions. Mouse vacancy/gap/Add/outside,
preview/cancel, keyboard/reduced motion and Chromium touch autoscroll preserve
the original geometry and commit only on valid drop. Two held and failed private
blob reads keep their reserved-card geometry and individually retry, without an
asset/version change. DEC-151's historical local-preview-until-remote policy is
not implemented by the current private loading placeholder; this check does not
claim local-preview UX equivalence. Story field/caret, menu attachment, focus
and responsive evidence remain covered in that scenario. These five passed
10/10 across Chromium/WebKit, and the first two upload scenarios passed their
4/4 recheck. One initial run was interrupted after five completed Chromium
passes; the two affected preparation/status cases then passed 4/4 and the
other five WebKit cases 5/5. No runtime change; the eighth historical story
editor case and the exact full matrix remain under verification.

## 2026-12-31 — Dedicated media browser harness and first upload scenarios

**Implemented:** the guarded dedicated browser server delegates all four S3
object operations (GET/HEAD/PUT/DELETE) to the same disposable-database local
store used for fixture bytes, with actual checksums, conditional writes and
key boundaries; no external provider endpoint or DNS is used. It stops the
current central tick timer and manually drives the real bounded lifecycle
drain. The first two historical editor tests now exercise the real session
binding, single-photo upload and CAS contracts: a failed second upload holds
other changes, retries only its original key/version, retains the first asset,
and stays private to its owner; JPEG/PNG/WebP are decoded and retained in exact
sequence, with cancellation and actual single-asset crop replacement after
reload. These 4/4 dedicated Chromium/WebKit cases passed without skips or
retries, including 320–1440px retry-state geometry. The two-engine recheck
also confirms Story, Review, Back and edit stay disabled after the 503 and
during the held retry, then re-enable when the upload succeeds. Fence, mobile TypeScript,
ESLint and docs checks passed. The other six dedicated scenarios (12 browser
cases) and the wider maintained browser matrix remain under verification.

## 2026-12-31 — Work photo editor return focus

**Implemented:** a cancelled editor of an existing Work photo restores focus
to the remounted edit control for the same asset ID, not to the unrelated Add
control or a possibly different photo position. Restoration is limited to this
cancellation and does not take focus from an already focused control. Existing
avatar/new-photo behavior is unchanged. The real browser media test reproduced
the missing focus in WebKit; after correction, Escape and keyboard opening
followed by the explicit Back control restore it in both engines, without a
content version change or an upload. Subsequent crop confirmation performs
one replacement with the same CAS provenance. The existing independent gallery
geometry/reachability case passed 2/2 on Chromium and WebKit.

## 2026-12-31 — Login return-page browser contracts

**Implemented:** the login sheet checks a real approved public author, not
an obsolete seed slug. Backdrop, Escape, keyboard close, swipe and desktop
close return to that author; the exact route, identity, keyboard focus,
responsive geometry and form error/value checks are retained. The complete
login file passed 8/8 Chromium and WebKit without skips/retries. Runtime
unchanged; the wider browser matrix is still under verification.

## 2026-12-31 — Media retry and local draft recovery

**Implemented:** image reads accept a bounded positive `media_retry` cache-busting counter without forwarding it to image selection or authorization. Unknown/malformed queries still fail; private, hidden and revoked media remain denied. Local draft restore now has causal browser coverage of rejected saving, restored content and a single successful write with unchanged identity. Verified 12/12 dual-engine browser, 78/78 focused units and 7/7 local media integration checks; live R2/CDN remains separate.

## 2026-12-31 — Profile field and calendar browser contracts

**Implemented:** `figma-text-field-focus.spec.ts` uses current strict author
fixtures, the locked pending profile and the actual draft wizard fields.
The scheduled-auction `DateField` replaces the retired achievement-calendar
entry; keyboard focus moves through the enabled days with the same monochrome
outline and the selected date returns to the form without a listing mutation.
Mobile/desktop typography, viewport and editability, disabled/error borders,
and the global and OTP focus checks are retained. The complete file passed
20/20 in Chromium and WebKit without skips/retries. Runtime unchanged;
the remaining wider browser gate is still under verification.

## 2026-12-31 — Work draft Back during save

**Implemented:** a second browser Back while the first exit is saving a work draft no longer invalidates the original pending traversal. A successful save resumes the original Back once; failed saves retain the editor and dirty input. New actionable or auth traversals still supersede earlier callbacks. Restored creator/draft browser scenarios and verified 54/54 Chromium/WebKit, 28/28 focused unit tests.

## 2026-12-31 — Error and registration browser coverage

**Implemented:** six `figma-error-state.spec.ts` scenarios check a single
visible and accessible retry state across mounted routes, unaltered brand
geometry/keyboard behavior, protected account recovery and active Explore
inline recovery. The guarded local E2E API reuses the synthetic legal pack
in a temporary directory, redirects only the packaged legal reads and
runs the real version/digest checks. Real registration verifies current
versions, explicit confirmations and email proof; the unavailable-documents
case still denies progression and preserves the entered email. All 18
selected Chromium/WebKit cases passed without skips/retries. The registration
version accepts both published edition kinds; six default rechecks and two
caller-owned commerce registrations passed. No production legal files/runtime
changed; actual publication and remaining browser gate are still unverified.

## 2026-12-31 — Explore browser contracts

**Implemented:** `catalog-pagination.spec.ts` now owns both filtered catalog
and Search pagination, with all four real entry scenarios retained. Each
validates both API pages against ordered fixture identities, `hasMore` and
visible results; Back restores both pages and scroll in Works. The obsolete
`total` expectation and duplicate test file are removed. `explore.spec.ts`
checks the shared query with section-local filters/sort, and the hover check
uses the active tabpanel rather than an inactive Home card. Chromium and
WebKit passed all 12 affected cases, no skips/retries. Runtime unchanged;
the remaining wider browser matrix is still under verification.

## 2026-12-30 — Guest Create cancellation

**Implemented:** closing login opened by a guest from a public author page returns to that mounted page. The protected Create destination is used only after successful login. Direct Create login without a public opener still closes to Home. See `AuthViewport`, `auth-focus-restore` and `author-static-header`.

## 2026-12-30 — Photo browser gate

**Implemented:** the wrong-root photo collection is replaced by the dedicated
Expo-route check in the shared current-journeys release job. Coverage is unchanged
(202 application and 41 photo cases per engine); the isolated browser harness
now tests current prepared Work pixels and no-change reopening rather than
historical crop metadata. Independent original-file pixel geometry, all EXIF
orientations/rotate/flip and the exact 302×368 preview are retained. The final
dedicated run was 82/82 in Chromium and WebKit, no skips or retries; mobile
typecheck/lint and ops checks passed. The wider application matrix remains
under verification.

## 2026-12-30 — Account settings header

**Implemented:** `AccountSettingsScreen` reuses two equal settings-sized
`FigmaIconButton` controls; the title remains centered when resized and both
buttons dismiss to the account page from the full 44px target. The unchanged
centering assertion and a new edge-click/keyboard scenario pass in both browser
engines. No route, session, API or shared BackButton policy changed; native
touch parity remains Needs verification.

## 2026-12-29 — Restored buyer: operator check

**Implemented:** the pilot [operator report](../launch/OPERATIONS.md#38-мошенничество-захват-аккаунта-бан) lists account-level cap events by stable ID, without a last-poll timestamp that could miss a later commit. Verified on local PostgreSQL 16: banning the leader restored a fourth live lead, preserved the existing order and emitted one event even after a repeated ban. The read-only report found that event after commit; the order queue contained only the flagged order. Two simultaneous settlements of the restored auction created one winning order. No API, schema or sanctions changed.

## 2026-12-29 — Auction settlement under a media backlog

**Implemented locally:** the private and scheduled tick offers expired auctions the first half of its existing 20-second budget, leaving the rest for maintenance. `commerce-tick.integration` checks that consecutive slow cleanups do not leave a winning bid without an order, without a visitor opening the lot. `tick.service` checks the reverse budget boundary and heartbeat. Live cron/provider latency remains unverified.

## 2026-12-29 — Bid amount feedback

**Implemented:** `BidSheet` keeps the buyer’s input when an auction quote rises and explains invalid amounts at the field. The action never shows an earlier amount or resubmits an unchanged quote the server just refused while its replacement is loading, even after closing and reopening the sheet. The commerce browser journey covers two competing buyers: one stale bid is refused, then one corrected, confirmed bid is accepted. API, monetary rules and idempotent retry ownership are unchanged.

## 2026-12-29 — Work draft field names

**Implemented:** the nine optional text inputs in `ProductDraftAboutStep` show their own names instead of nine identical hints. The 390px work-creation browser test checks visible names before entry, floating labels on focus and five saved values after reload in Chromium and WebKit. Draft validation, API fields and storage are unchanged.

## 2026-12-29 — Login and registration form owners

**Implemented:** the login and registration routes import their own forms. Nickname feedback has a presentation owner, and both forms reuse the published-document read without sharing session state. Registration retries an interrupted initial read after a React effect restart; a failed read still needs an explicit retry. The history regression starts with an installed session so it tests the history event rather than query notification timing.

**Needs verification:** the DB-first `requireRegistrationVersion` and form require published versions before registration; the historical DEC-125 design text permits submission after a failed document read. This refactor keeps current enforcement. Confirm the intended rule before changing the contract or publishing the service.

## 2026-12-29 — Inactive links and catalog test harness

**Implemented:** the previously recorded inactive-link defect is resolved: disabled/loading `FigmaButton` keeps an accessible link name/role but no active destination, and loading exposes `aria-busy`. Actual pointer/Enter checks and the enabled path passed in Chromium/WebKit (12/12 button matrix including unchanged geometry/motion scenarios); physical native-device behavior is not verified. Category sharing now exercises four real screen consumers over one unresolved request, and public-author gallery tests retain transient retry, ordered deduplication and denied/missing-content boundaries. The four targeted scenarios remain four with fewer mocks and 361 fewer test lines; 26 targeted unit cases and six synthetic local guest-browser scenarios passed on the test-only branch. No catalog runtime, API or database changes.

## 2026-12-29 — Button contract test consolidation

**Implemented:** shared button/style runtime checks were reduced from 32 to 20 without changing application code or design, with valid/invalid action combinations checked by mobile TypeScript and real wrapper target assertions retained. The existing rendered SVG matrix and focus/reduced-motion scenarios passed 10/10 across Chromium/WebKit, using the accepted foreground color for non-solid variants; they remain required in the default sharded release browser matrix, outside `browser:current`. **Needs verification:** an inactive `FigmaButton` with `href` still navigates on pointer/Enter in both browsers, and loading lacks web `aria-busy`. Repair the real shared-control behavior and cover actual inactive and active actions; no test-only workaround.

## 2026-12-29 — Unverified login to a protected destination

**Implemented:** a signed-in user without a verified email who follows a login return link to `/profile` reaches the verification form without a page reload, with the original protected destination retained. `ProtectedRoute` subscribes to committed browser locations through the existing history owner; stale outgoing layouts still cannot redirect an unrelated page. No server permissions, stored data or native route policy changed. The soft-navigation failure recorded in the test-consolidation entry below is resolved.

## 2026-12-29 — Focused test consolidation

**Implemented:** merged duplicate mobile header, dialog, icon and presentation checks into owner suites (84 → 55 targeted cases). Disabled providers are checked through the rendered login and must not start a provider request. Auth protocol/form/nickname coverage (90 → 83 targeted cases) retains stale-response and clock boundaries, replay versus new code, failed delivery/read retry, historical non-writable nicknames and invalidated old codes; shared synthetic fixtures stay in `test/support`. No runtime rules, timeouts, dependencies or API changed. **Needs verification:** the existing legacy unverified-login redirect can stay at `/profile` until reload in both browser engines; retain its route assertion and repair the navigation separately. Direct verification-page probes are not a pass of that route.

## 2026-12-29 — Private commerce lists during an outage

**Implemented:** a temporary read failure no longer removes an already loaded complaint, review order, or deal. Open and closed deals load independently. A failed next page retries its own cursor; stale complaints cannot be resolved. A non-transient read drops its rows; a shared commerce 403 retires order and admin caches and old commands together. A fresh session check permits new reads, not old rows. Confirmed admin role reopens role-only moderation and lot removal even without verified email; orders and complaints remain closed until email verification is confirmed. Loss of admin role does not prevent verified participant access. Selected order details revalidate before first display and admin correction is unavailable while refetching. Covered by admin/participant session regressions and both local commerce browser journeys; no API, database or role changes.

## 2026-12-29 — Release gate and recovery checks

**Implemented:** the manual release gate retains root verification and the sharded browser matrix and now calls the same SHA-pinned current-journeys workflow as Browser E2E. `OPERATIONS` and the release runbook describe the DB-first model, manual trade outcomes and linked, non-empty DB/media restore evidence. Locally on PostgreSQL 16: 12/12 current Chromium/WebKit journeys; a disposable dump/restore preserved the 2 orders, 2 bids, 2 listings and matching private/public media metadata, with no dangling bids or inconsistent orders. The catalog transport test uses the full fetch input signature; mobile typecheck and its 14 cases pass. **Needs verification:** hosted release run on the chosen SHA, real object bytes on restored cloud buckets, legal publication and live providers. No production changes.

## 2026-12-29 — Wave 4: test organization and acceptance stabilization

API and mobile unit tests live in mirrored `test/unit` directories; shared
fixtures live under `test/support`. Moved 134 previously colocated test files
without changing their assertions. The test-only setup and synthetic server
environment no longer enter production API output. The draft commerce gate
runs the current unit and PostgreSQL regression suites; no new dependencies,
schema migration or service. The real browser fixture seeds one explicitly
synthetic public portfolio and its local media, independent of test order;
canonical Explore navigation replaces retired standalone catalog URLs.

Measured tracked non-test TS/TSX/JS lines from the pre-refactor main to Wave 4:
API 29,409 → 14,861; commerce 4,195 → 2,462; mobile 48,247 → 41,772. These are
size measurements, not coverage or performance claims.

Verified on a disposable PostgreSQL 16 database: 23 integration suites/135
checks (including media compensation); independently repeated all six media
checks after isolating manual ticks, explicitly ordering the paused publisher
and revocation jobs, and measuring actual receipt authorization calls rather
than asynchronously delivered query-log events. The real mid-read session
revocation returns 404. Current live browser journeys passed 12/12 and a
focused acceptance group 14/14 across Chromium and WebKit. Cloudflare 82,
Markdown links across 108 files and production-mode Expo SPA export passed.
The local Linux/amd64 API image passed native Argon2/Sharp/Prisma, four fresh
migrations, HTTP/auth boundary and SIGTERM with synthetic configuration only.

The partial legacy 244-case Chromium diagnostic stopped after 18 cases (10
passed, seven failed, one interrupted), not a green visual gate. It exposed
an actual logout routing defect. An explicit, current-flight logout requests
home after the server attempt but before local session retirement; superseded
or aborted writes cannot navigate the next actor. Actual browser tracing also
showed that Expo reports `/` before the nested Stack mounts on a direct
`/admin` visit. A denied protected layout now uses the real browser location
for route ownership and the safe return URL, leaving native focus behavior
unchanged. Four regression cases failed before the actual-location fix and
38/38 focused tests passed afterward. The unmodified real logout journeys
passed 8/8 in both browser engines, including Back, session denial and direct
re-entry. The stale curator-only visual assertions were retired per RFC §5;
current Home and related image/frost/glass checks passed 14/14 across both
engines with active card dimensions and geometry tolerances intact.

A second full integration pass exposed a genuine emergency session-revoke
HTTP 500: PostgreSQL clock correction moved backwards by 3 ms after a proof
was created, rejecting the lifetime constraint. One locked parameterized
update now clamps each consumed proof timestamp to its own evidence dates;
no schema or API changes. A deterministic future-created/verified proof
reproduced 500 before the fix and 200 after, with exact unchanged results
and audit count on replay. Four targeted PostgreSQL suites passed 49/49 and
unit checks 8/8. Whole local `pnpm verify` exited 0 after these fixes:
13 typecheck tasks, both lint tasks, API 43 suites/268 tests, mobile 150/1045,
config5/contracts56/client53/database13, ops28, E2E fence, 23 PostgreSQL
integration suites/135 tests, and Web/iOS/Android Expo exports. A subsequent
stronger browser assertion exposed nested initial-route defaulting for specific
protected deep links. While `/auth/me` is pending, the first owned browser
location is retained only for the current layout/history entry; a new entry,
Back traversal, navigation outside the owner or successful authorization
retires/replaces it. Four red tests became green (42/42 focused). Exact
`/profile?step=photo`, `/products/new`, `/account/settings` return targets
passed on real guest direct visits in both engines. The 38-case active matrix
had 34 passes and four failures (two engines × profile return URL and a
retired filter-count locator); corrected focused rerun 12/12 passed, including
actual selected category/material restoration after Back and reset. Actual
runtime/source freeze thereafter. Final whole `pnpm verify` exited 0 with
API 43/268, mobile 150/1049, all shared/ops checks, 23 PostgreSQL suites/135,
typecheck/lint and Web/iOS/Android exports. The subsequent current live browser
rerun surfaced a WebKit password-recovery logout test race (7/8 portfolio;
commerce not run). A sanitized reproduction showed the test hard-reloaded
settings while login navigation was still in flight: the failed click never
reached the DOM or sent a logout request. Synchronizing on the actual settings
screen and asserting the POST 201 before `/me` 401 fixed the harness without
changing runtime logic; three repeated real WebKit flows passed. The final
`pnpm test:browser:current` exited 0 on fresh synthetic PostgreSQL 16:
8/8 identity, portfolio, guest/admin cases and 4/4 commerce cases across
Chromium and WebKit. The concurrent final Linux readiness smoke first
exceeded its budget; the repeat after the workspace build exited 0 with native
modules, four real PG16 migrations, HTTP/auth boundary and graceful SIGTERM.
Final production-mode SPA export and 108 Markdown files also passed; no
external provider or production deployment was used.

The previously accepted +7px settings header geometry discrepancy remains
separate. Current catalog/navigation checks are not a claim that every legacy
visual case passed.

## 2026-12-29 — Wave 3: commerce cutover and independent corrective review

**Implemented and verified locally for the active MVP journeys; release remains
Partial.** The current `CommerceModule` owns listing create/cancel, frozen
pricing, bid admission and replay, fixed purchase, bounded auction closure,
orders, participant reports and admin review. No new table, migration or
package is needed. The admission switches default off and require the published
commerce legal pack. Existing commitments remain visible during a pause and
settle without automatic offers, strikes or notification delivery. Ban and
publication moderation cancel or rerank under the shared mutation gate; active
reservations are retained and appear in a bounded admin review list. Exact
private receipt covers and current party contacts use the installed-session
binding. See [commerce workflow](../../apps/api/src/commerce/README.md).

Independent review found and fixed actual regressions: RUB 500-to-525 quote,
owner cancellation after historical void bids, paused-rule renewal, exact
request replay after an accepted but lost response, stale report/order page
cursors, current contact retention and recovery of a previously mounted draft
on transient capability errors. Browser Back now restores the exact entry
before the existing draft save, retries the same draft on failure, and replays
only an owned, clean traversal; both browser engines passed the actual PG16
failed-save/retry/Forward/clean Back case. The final focused history/ownership
regressions passed 28/28, including delayed traversal and revoked actor.

On isolated PostgreSQL 16.15, all four baseline migrations and checks, empty
rollback and fresh reapplication passed. Three sets of 50 real concurrent
HTTP bid requests gave p95 933/878/932ms (existing 1500ms gate), with the exact
winning fact and at most one order; local numbers are not a production SLA.

`pnpm verify` exited 0 on the frozen W3 implementation before the final Back
correction: all 13 typecheck tasks, both lint tasks, API 43 suites/268 tests,
mobile 149/1036, config5/contracts56/client53/database13, ops27, E2E fence,
23 real PostgreSQL integration suites/135 tests and Web/iOS/Android Expo
exports. After the Back correction, full mobile typecheck/lint and targeted
unit + real PG16 Back tests passed. Current real browser suite: 8/8 identity,
portfolio and guest/admin paths +4/4 commerce paths in Chromium/WebKit,
including lost purchase response/replay, bid, close, refusal, relist, report,
private receipt and actual PNG; default representative guest/admin/public
JPEG export 6/6. Cloudflare 82, documentation 108, native packaged Prisma SQL
probe green. Code generation is dotenv-free, local and independent of a real DB.

Remaining Wave 4: final exact-tree rerun after remaining test separation;
legacy default-browser fixture/route migration and broad visual verification.
The earlier default ancillary pass was 56/64; it exposed the now-fixed Back
bug, obsolete `/works` expectations, empty-catalog fixture assumptions and the
previously accepted +7px settings header geometry discrepancy. Do not equate
these with a fully green all-visual gate. Separate release gates still require
actual legal publication, live SMTP/OIDC/R2/CDN revoke/heartbeat and cost,
verified backup/restore and real device authentication; no production action.

## 2026-12-29 — Draft recovery during author-profile outages

An open draft retains its text read-only while the author profile is unavailable. A failed initial check, a denied profile, or a retired session cannot use that cached approval. Background saves and submission check the live profile, including between saving and submitting. Verified the outage and retry in local Chromium and WebKit.

## 2026-12-28 — Corrective pass after independent Wave 1–2 review

**Verified locally for the active identity/catalog/media flows; whole release
remains Partial.** Bound private API authorization to the installed session
instance without exposing the cookie SID; stale shared-cookie tabs, login,
logout, callback and recovery cannot act as a different session. Unbound
optional reads are public-only; deliberate discovery and private-cache/draft
lease retirement are separate. The actual HTTP regression switches from A to B,
rejects stale A fresh Work creation, private read and logout, then lets current B
create exactly one owned Work. Cheap admission precedes Argon2; OTP pause survives
reload; the existing tick prunes expired sessions in bounded batches.

Corrected abandoned STAGING submit, original-size photo recrop/format/size,
set-based author generation invalidation and job reservation, overdue revocation
health and bounded drain, safe error logs and private preview metadata cleanup.
On isolated PG18, a 150-work/300-public-object fixture went from 1,213 SQL
statements to 15 for suspension (30ms); reapproval used 16 (61ms); one local tick
processed 201 jobs in 1.31s. Actual HTTP ban of 202 assets/403 objects used 27
statements (51.1ms); existing active trade and exact receipt references retained.
Local numbers are not a Neon or CDN SLA. No new tables, dependencies or service.

Client: shared search text, stable server draft ID while typing, debounced
meaningful text/story saves using existing CAS, local conflict recovery, pending
upload replay before text write, no dirty/busy navigation loss. Reuse cabinet
hide intent; on transient next page failure retain earlier cards; on 403/404
remove stale public content. Admin detail includes safe category/author/actor
labels. Actual live browser broke on a queued navigation before busy unlock;
fixed at the existing guard, then reproduced/fixed intentional dirty leave and
verified exact action dispatch. Independent repeat reviews found no unresolved
P1/P2 in the changed active flows.

Final exact Node22/isolated PG18: API 41 unit suites/258 tests, 13 integration
suites/97 tests, mobile 147 suites/1033 tests, mobile ESLint, five shared builds
and typechecks/176 checks, Cloudflare 82, ops 27, docs 108, Expo static export.
Real current app `test:e2e:current`: 4/4 Chromium+WebKit (47.2s), including
cross-tab session, author/Work save, same focused input after initial autosave,
resume/recrop/conflicting CAS/moderation/search/visibility. Selected unchanged
mock layout/auth 14/14; the previously accepted +7px settings heading geometry
exception remains separately failing (two browsers, assertion retained). Safe
local rollback fence: 12 tests plus actual scratch DB refusal and empty reset;
all corrective test databases and synthetic media/mail/harness cleaned, isolated
PG stopped. No real provider or deployment.

Full API build/typecheck 188/662 legacy diagnostics and lint five obsolete imports;
mobile typecheck 94 legacy diagnostics, exactly prior known baseline. Do not
claim `pnpm verify` green. Wave 3 must migrate retained private receipt media to
bound API, implement trading and consume the same mutation gate. PG16, live
SMTP/OIDC/R2/CDN revoke under real wake/cost constraints, native auth, legal and
production restore/rollout remain release requirements. No production cron
activated. See current [architecture](10-CODE-ARCHITECTURE.md), module notes and
[release plan](../launch/README.md).

## 2026-12-28 — Current MVP test quality audit

**Verified locally for current W1/W2 scope; full release still Partial.**
Consolidated redundant mocks, literal/implementation checks and repeated mobile
cases without removing commerce/visual/security regressions that need Wave 3
migration. Current catalog negatives assert actual status/API code and unchanged
database state; real admin and registration HTTP tests replace weaker mocked
duplicates. Registration fixtures now use valid input for consent/expired-proof
failures. Replaced an actual stale VERIFY_EMAIL issuance race: reservation
rechecks the server-captured session version under the existing auth lock
before mail budget or challenge creation, after external Turnstile finishes.
No production mail, schema or lock expansion.

Current smoke rejects HTML/invalid JSON API responses, web authorization
failures, invalid redirects and unsafe base URLs; synthetic negative tests
replace a list-only assertion. Shared package tests are typechecked separately
and do not enter build output. Current draft selectors include session,
catalog, UUID, search and cabinet regressions; full release gate unchanged.

Mobile 147 suites / 1011 tests passed (previously 150 / 1062), full lint green.
Current API unit 256/256 (broader scope than the previous 199 checks),
13 real current PG suites / 89 tests passed under the default configuration.
Integration files run serially against the shared test database because
PostgreSQL advisory locks are database-scoped, not schema-scoped; deliberate
concurrent requests within individual cases remain concurrent. Media race
fixtures explicitly specify due-job order and verify each durable state.
Shared config/contracts/client/database 162 tests, Cloudflare 76 and ops 27
passed.
The explicit isolated `test:e2e:current` command now runs both identity and
portfolio live flows on Chromium and WebKit (4/4 passed). Manual test harness
disables the wall-clock timer only for that test process and explicitly invokes
the real guarded tick route to prove pending media is invisible before actual
publication; production scheduler unchanged. See [browser setup](../../apps/mobile/e2e/README.md).
Whole API/legacy E2E build and typecheck remain Wave 3 blockers; no tests
hidden to claim a full green release.

## 2026-12-29 — Work editor and read-only status

**Implemented:** `ProductDraftScreen` selects the wizard or read-only status from the existing edit permission. The status header cannot submit a work; only the editable review step can. Server saves, moderation, ordered history and photo ownership stay with their existing owners.

## 2026-12-28 — Wave 2: author, work, media, catalog and moderation

**Verified locally for Wave 2; whole application Partial until Wave 3.**
Current API composition registers the new Author/Work/draft/portfolio/media/admin
owners on the approved baseline; legacy commerce, analytics, notifications and
fraud-scoring runtime are not registered. Author profiles and works are current
records with CAS, bounded story blocks and shared gallery media. Account
moderation invalidates proofs/sessions and hides publication in the same
transaction. Media preparation uses Sharp and the existing Nest file-type
validator; exact revocation, generation and quota metadata protect against late
uploads and retry. Dynamic catalog JSON is not shared-cached. See
[work owner](../../apps/api/src/products/README.md),
[media lifecycle](../../apps/api/src/core/media/README.md), and
[admin](../../apps/api/src/admin/README.md).

Node 22 / isolated PostgreSQL 18: combined W1/W2 83 real HTTP/PG integration
checks passed, plus final media regression 4/4 after validator reuse; 199/199
scoped API unit checks. Shared packages 166/166 tests and five typechecks,
mobile 150 suites / 1062 tests, mobile ESLint and Expo web export passed.
Exact current sources passed the real local browser portfolio flow in Chromium
(18.0s) and WebKit (29.8s): registration, author draft/avatar restore and
moderation, work photo and story, conflicting edit with preserved local text,
return/re-submit, approval, guest search/visibility, withdrawal and ban.
Guest/private media denial, old generation rejection and session revocation
were checked. Actual API/DB/local storage; only mail, Turnstile, and legal
test sources are synthetic. Cloudflare 76 checks, ops 26, workflow 8 passed.
Independent review closed stale create/upload token and text loss, session
switch, media late PUT after revoke, cleanup priority, missing author fields,
dynamic cache, editor navigation and administrator A-to-B session replacement
(race-proof intent, PII and dispatch; five real component regressions).
No production deployment.

Whole API build still reports 188 diagnostics in retained inactive W3 source;
full API typecheck 662 including obsolete trade test fixtures, full API lint
has five unresolved imports in those retained tests. Mobile typecheck reports
94 legacy E2E/permission-fixture diagnostics; no current source/unit/new W2 E2E
diagnostics. These are explicit Wave 3 integration work, not skipped gates.
Before trade activation, implement actual closure/void/re-rank/order review
under the shared mutation gate; preserve historical receipt evidence. PG16
target, real R2/CDN revoke SLA, real SMTP/OIDC, final legal and production
release remain separately unverified.

## 2026-12-28 — Wave 1: identity and auth-abuse

**Implemented locally for the identity slice; whole application Partial.**
The approved 20-table baseline is committed at `e298ab7b`. The live identity
path uses `auth_challenges`, `rate_limit_counters`, `auth_sessions`,
`external_identities`, `users`, and `legal_acceptances`; no old auth proof or
operation ledger. Auth policy is validated from ENV, SMTP reservation is
idempotent and outside short transactions, session lease and store pools are
independent and transaction-pooling compatible. See
[`auth` engineering notes](../../apps/api/src/auth/README.md) and
[`auth-abuse` policy](../../apps/api/src/antifraud/auth/README.md).

Actual checks on Node 22 and disposable PostgreSQL 18: identity 23 integration
and 58 unit tests, auth-abuse/rate 17 integration and 103 verified unit checks,
local mail 4 unit checks, mobile auth/session 208 unit checks, Cloudflare
configuration 50 worker and 26 script tests plus 7 workflow regression tests.
Chromium and WebKit each passed the actual local Expo/HTTP/DB registration,
password login/logout/reset (including reuse rejection) and email-code login
flow using isolated test-only legal, mail and Turnstile sources. Independent
reviews identified and closed fresh-flow OTP cooldown/attempt bypass,
obsolete session save/cookie and pool starvation, pre-revocation proofs,
ambiguous send/verify, and stale legal retry. Local tests and verification
only; no external provider or production release verified.

Remaining integration is the rest of the 20-table cutover (catalog, media,
admin, commerce). Whole-workspace builds/typecheck are not claimed green
until old model consumers are migrated. PostgreSQL 16 target, actual R2/CDN,
production SMTP/OIDC, final legal publication and release approval remain
required. Wave 2 subsequently implemented the shared admin ban/revoke owner; see the
newer entry above. No production data was reset.

## 2026-12-28 — Финальный DB baseline Wave 1 (DEC-155)

**Partial.** Модель — 20 прикладных таблиц, 228 столбцов, 27 enum; сохранена
история создания работы (`work_story_blocks`), серверный черновик с CAS,
опциональная заметка об уникальности/тираже. Единые медиа с поколениями публикации
и checksum исходного запроса, разделённые этапы auth challenge, целевые индексы
поиска и стабильной выдачи. Четыре чистые миграции, комментарии PostgreSQL на все
таблицы, столбцы и enum; только 18 фиксированных категорий, без демо-данных.
На отдельном локальном PostgreSQL 18.4 (Docker/PostgreSQL 16 недоступны) пройдены
fresh deploy, повторный deploy без изменений, Prisma diff без расхождений,
SQL-smoke, безопасный отказ rollback без подтверждения и при наличии записи,
empty rollback и новый накат. Shared `pg_trgm` остаётся в public; проверен накат
в двух отдельных тестовых схемах. Синтетический EXPLAIN ANALYZE на 1 000 авторов
и 10 000 работ подтвердил применение индекса выдачи и trigram поиска по редкому
названию работы; для поиска по 1 000 авторам планировщик выбрал seq scan.
Это не измерение production SLA. API/UI/jobs и live CDN/юридическая приёмка
остаются следующими этапами; production не изменялась. См. [DDL](../../packages/database/README.md).

## 2026-12-28 — DB-first MVP simplification

**Partial.** Согласована чистая локальная baseline-модель 19 таблиц (18+резерв
критической доставки). Прежнее содержимое ветки сохранено перед изменениями.
Убраны из целевого MVP workflow согласования категорий, параллельные публичные
версии/черновики, второй шанс, автоматические страйки, развитые уведомления,
отзывы и дополнительные сущности. Публичный профиль/работа проходят ручную
проверку, изменение требует снятия и повторного одобрения. Согласованы минимальные
торги, заказы и обращения; API/UI/jobs, seed текущего приложения и live проверки
требуют отдельного перехода. Старый runtime на новой БД не запускаем; новую
модель не деплоим и не применяем к существующей базе. Проверки DDL/миграции —
владелец [database](../../packages/database/README.md). Публичные правила сделки
и законность обработки/хранения — незакрытые release gates.

## 2026-11-10 — Additive demo catalog import

**Implemented.** `scripts/ops/import-demo-catalog.mjs` and `lib/demo-catalog.mjs`
import 12 synthetic authors and 48 published works with existing PNG fixtures.
Dry run is default; production apply requires explicit confirmation, the configured
direct Neon endpoint and TLS. Imports preserve existing users and operator edits,
reject identity collisions, serialize with an advisory transaction lock, and verify
private R2 objects before committing published revisions. Demo users have no
password and use reserved `.invalid` addresses. The manual `demo-catalog.yml`
workflow uses Environment `prod`, main only, and production deploy concurrency.
Local PostgreSQL tests pass for preservation, repeatability, publication,
storage-failure rollback and collision refusal; fixture and target boundary tests
pass. Database build/typecheck, ops tests, ESLint, docs links and the full PR Verify
passed. Live import run `42780518015` succeeded; production contains 12 demo
authors and 48 works. Public authors, works, individual author/work and author
photo reads passed. The initial exact-hostname refusal and invalid 7-character
work public IDs were corrected; generated IDs now match the 11-character API
contract, and only the 48 imported rows were repaired. No API or schema changes.
Cloudflare deployment `42780295749` passed; final release of script fixes pending.

## 2026-11-06 — Concurrent moderation post-commit REVOKE

**Implemented locally; GitHub CI needs verification.** `AdminModerationService.updateSellerStatus` and
`FraudSignalsService.updateUserStatus` commit status, ban session invalidation,
audit and REVOKE journal before `MediaLifecycleService.deliverRevokes` attempts
delivery. Busy leases leave work for tick without a false HTTP failure; storage,
purge and database failures remain journaled/recoverable or logged by operation id.
Fresh repeated suspension is a no-op after active-admin and target validation;
stale targets still conflict. `work-media-http.integration.spec.ts` holds enqueue
and PUBLIC delete independently, checks both committed HTTP successes, exact
shared-object leases, audit/session idempotency and tick completion. The same
owner covers transaction rollback and delete/purge recovery; scheduler/database
outage and exhausted-operation checks live in the existing recovery owners.
Node 22: full API integration 47 files / 647 passed, one browser smoke skipped;
API unit 81 files / 1155 passed; API/dependency typecheck, lint and build passed.
The controlled concurrency scenario passed three additional runs; docs links and
diff checks passed. An isolated UTC PostgreSQL removed shared-database migration
contention, timezone failures and initial database-creation races observed during
setup. New GitHub Verify is pending. Live R2/CDN and scheduled execution remain
unverified; physical revocation is eventual.

## 2026-11-05 — W5 technical integration checks

**Partial; needs device verification.** `commerce-live.spec.ts` now exercises all
four formats, a failed cover request and retry, download fallback, auction data,
and a completed order receipt after the public work is deleted, using the real
API and disposable PostgreSQL. Node 22: live Chromium/WebKit 10/10 and export Chromium/WebKit 6/6; API orders
and media integration 104/104; share/receipt unit 26/26; orders service 4/4;
contracts 112/112 and API client 60/60. API and mobile typecheck and lint passed;
API dependency and mobile web builds passed. Database test server used UTC to
match timestamp fixtures. Browser Web Share was simulated; physical iOS Safari
and a trusted HTTPS application stand remain unverified. PR #101 changes image
security and has merged separately; verify this branch against that integrated
code before release. Backend must precede frontend. Visual acceptance is deferred:
see [AFTER-WAVES](../launch/AFTER-WAVES.md).

## 2026-11-05 — W5 link and logo details

**Partial.** Work exports replace outlined link text with a light chip and dark
text. The shared Canvas renderer supersamples the existing SVG without changing
its Figma outline; receipt uses the same render path. Chromium/WebKit checks and
local before/after crops cover the change. The irregular mark is in the original
vector; visual acceptance and physical Safari remain open.

## 2026-11-05 — W5 logo export quality

**Partial.** `share-card/logo.ts` sizes the original SVG viewBox before browser
decode instead of enlarging its intrinsic 164×53 raster; the renderer checks
Inter loading. Work-card link text uses the canonical bid.place path with a
dark stroke for contrast. Physical Safari and visual acceptance remain open.

## 2026-11-05 — W5 image and receipt follow-up

**Partial.** Work templates use a contained image and blurred backdrop so framed
photos are not automatically cropped; receipt export can render without a cover
when the saved order cover is null. Chromium/WebKit confirmed both receipt cases.
Original composition, title and link legibility remain NEEDS-FIGMA; screenshots
are local review artifacts and visual acceptance is not complete.

## 2026-11-05 — W5 receipt compatibility

**Partial.** The old strict `OrderDetail` and admin attention shapes are restored.
`GET /api/orders/:publicId/receipt-data` returns only saved receipt fields for
the buyer or seller of a COMPLETED order, with `private, no-store`; the web
client requests it at preparation time and checks its auth epoch before loading
the saved cover. The isolated PostgreSQL 55434 order integration checks old
responses, both participants, outsiders, admin, unfinished orders, deleted work,
retained cover and buyer denial of the original source. Rollout is backend first,
then frontend. The API image preview is the accepted MVP source for Original;
visual receipt acceptance and physical Safari remain outstanding.

## 2026-11-05 — W5 export implementation

**Partial; Needs verification.** Web `ShareSheet` prepares one selected work
format with the Canvas templates in `src/lib/share-card`; QR and link actions
remain available. The published cover uses anonymous API media, the saved crop
for non-original formats and a fresh lot read. `ReceiptExport` allows completed
buyer/seller orders and builds its data from an explicit whitelist, including
`sellerNameSnapshot` from the dedicated receipt endpoint rather than a live profile. The existing saved
order cover is fetched with participant credentials and guarded by the auth
epoch. Chromium/WebKit mocked-transport export scenarios pass; actual iOS Safari
sharing, cross-origin deployment CORS and retained-cover database integration
remain unverified. The API image route can return a preview derivative, so
Original may be smaller than the published full derivative; extreme aspect
ratios can fail when required labels cannot fit. Receipt design and the added
card fields remain NEEDS-FIGMA. The separate receipt endpoint preserves the old strict order response; deploy
the compatible API before the new frontend.

## 2026-11-05 — W5 approved source and media boundaries

**Partial.** The current Figma source and four format nodes are recorded in
[design status](../design/04-DESIGN-STATUS.md); the earlier missing-node report
below concerned a different file. Work and receipt export remain unimplemented.
The selected format examples do not locate every required W5 field and a receipt
layout was not identified. Order details do not expose the author name; public
work lookup can be unavailable for hidden or deleted work. The saved order cover
is session-protected, so any later implementation must use the participant's
existing authorization, avoid private source images and reject stale session
results. File sharing on physical Safari and cross-origin credentialed media
loading still need device verification. No API or commerce behavior changed.

## 2026-11-04 — W5 share export groundwork

**Partial; NEEDS-FIGMA.** `apps/mobile/src/lib/share-card/layout.ts` provides
format dimensions, centred cover/contain geometry and grapheme-aware text
wrapping; `share-file.ts` provides file sharing, cancellation and download URL
cleanup. Owner unit specs pass. Neither helper is connected to a screen; Canvas
renderer, templates, work export and COMPLETED-order PNG are not implemented.
Live Figma file `pAPQo6cADmG5XzVmBX76EE` did not contain requested node
`5091:30095`; local handoff index and portfolio library search did not locate it.
Exact layouts, five screenshots and visual acceptance remain blocked pending an
approved source. Order cover snapshots use `/api/images/:id`, whose access is
session-sensitive; privacy-safe export mapping and anonymous/public image access
must be verified before connecting the renderer. `OrderDetail` has no author name;
its existing public-work lookup and unavailable-work behavior need verification.
No API, Prisma or trading rules changed. Mobile typecheck/lint/web build and
unit checks are recorded in the draft PR; Chromium/WebKit export E2E not run.

## 2026-11-04 — PR 99 listing lifecycle and ban confirmation

**Partial.** `useListingCommand` captures auth epoch for create/recovery and
cancel; queued cancel checks ownership before POST and stale responses do not
refresh private state. `admin-commerce-screen` asks for confirmation with role,
target and reason, checks session/selection/target again and retains the existing
single-flight guard. Owner specs cover queued cancellation, same-account session
replacement, recovery, recheck, late responses, confirmation and cancellation.
Four affected owner specs: 41/41 PASS; mobile typecheck, lint without auto-fix
and web build PASS. Existing commerce Chromium/WebKit E2E: 6/6 PASS after the
listing fix and before the final admin-only cache recheck; these scenarios do not
exercise the admin confirmation. No commerce API or trading rules changed.
Visual acceptance remains open.

## 2026-11-04 — Integration PR preparation and session review fixes

**Partial (integration candidate; sales release gates remain open).** Full diff
from `origin/main` `14256245` through `19101991`: heads of PR #88–94 are included;
28 commits before these review fixes. Independent risk-focused review found
late private order cache writes, stale purchase/navigation and queued/Turnstile
POST boundaries, plus lookup→ban continuing under a replacement session.
`use-order-actions`, shared bid/purchase `useAttempt` and admin commerce actions
now bind each intent to its originating auth epoch and mounted/scope generation;
late results/errors are dropped and retired intents cannot send later POSTs.
The typed lookup→ban sequence stays in the existing admin action owner. Existing
owner specs cover unmount, same-account session replacement, scope round trips,
queued execution and delayed Turnstile/lookup. Regression failures were observed
before fixes; final targeted six specs: 43/43 PASS. Time contracts, API/runtime
and performance script unchanged; measured latency series is not repeated.
PITR runbook no longer equates READ ONLY/now() with a restore-point snapshot:
consistent reference reads and a verified snapshot↔T protocol are prerequisites;
PITR remains NOT RUN.

Read-only release-trigger check: GitHub production deploy is workflow_dispatch
only; production/staging Workers Builds triggers both empty. No repo webhooks;
`main` is not protected, so required Verify/review must be enforced operationally
before merge. No Cloudflare/GitHub settings changed. W6, PITR, production Cron/mail
and visual acceptance still block real sales; integration is not launch approval.
Mobile typecheck, lint without auto-fix and web build PASS; docs links PASS (105
files), diff check PASS. Six real commerce Chromium/WebKit E2E checks PASS (38.7s) after client guard
changes, on disposable 55434; temporary role removed and own schemas cleaned.
Independent re-review PASS: all four findings closed, no remaining blockers in
the reviewed scope. No new API integration/latency series or production action
in this review fix.

## 2026-11-04 — Three measured latency runs pass locally

**Partial (measured local PASS; production latency unverified).** Base `59f4248c`,
initially clean. One unchanged `pnpm --filter @bidplace/api test:performance`
series on Node 22.20.0/PostgreSQL 16.14, disposable 55434 only: fresh schema/API
process and 50 buyers per run, auth/setup outside bid timing, bid route cold,
full response body timed. Existing build reused; no new build or process stops.
Correctness PASS3/3; raw p95 **1174.381291 / 1072.119375 / 1110.421250 ms**,
each ≤1500; all run exits and suite exit 0. HTTP accepted/refused: 26/24, 22/28,
22/28; refusals only 409 `BID_TOO_LOW`, network/5xx 0 throughout. Each final price
25500 minor, bidCount/rows 26/26, 22/22, 22/22; tick200/order1 each.
[Measured reports and resource evidence](../audits/current/evidence/commerce-integration/2026-11-04-latency-results.json)
retain all three reports, source SHA/fingerprint, resource samples and historical
FAIL hash. During observed 20s: CPU idle43–63%, memory_pressure free34–39%,
swap-in141.625 MiB/swap-out0, compressor+678.531 MiB. Aggregate samples (~4s)
include setup/auth/background work; approximate run windows do not isolate bid
CPU/I/O or attribute paging. Nonzero swap does not invalidate measured PASS;
[W7 admission wording](../launch/waves/W7-final-checks.md#latency-контролируемый-стенд-и-следующий-диагностический-шаг)
now reflects the explicit user clarification. Historical latency FAIL remains
recorded; this pass under different conditions does not erase it or prove an API
fix. No runtime/threshold/retries/timeouts/W6 changes. Own schemas cleaned and
temporary restricted role dropped; no extra diagnostics or acceptance series.
Performance owner test PASS (3 runs, suite exit0); docs links PASS (105 files),
JSON/arithmetic/old evidence hash PASS, diff check PASS; independent read-only
review PASS. E2E/typecheck/lint/build not rerun: runtime unchanged.

## 2026-11-04 — Local process cleanup; latency still blocked

**Needs verification.** Base `de9e4aad`, initially clean. Authorized exact SIGTERM
stopped orphan mobile dev PID 8085 (8081) and temporary demo API PID 54850 (3001);
both exited, no SIGKILL/restart. Containers, data, editors, browsers, agent support
and system services retained. `pnpm build:api` PASS on Node 22.20.0 (5 tasks,
4 cached). After build, three resource samples over 32s still showed swap-in
14.297 MiB, swap-out 0, compressor −193.875 MiB, CPU idle 76/69/77%; protected
Planet VPN/Kimi/Spotlight activity varied. Occupied swap alone is not the blocker.
**ENVIRONMENT BLOCKED**; new runs 1/2/3 NOT RUN, no acceptance exit codes/latency
metrics. Historical correctness PASS3/3 and latency FAIL remain unchanged; no API
defect inferred or runtime optimization. Only disposable 55434 metadata checked
(PostgreSQL 16.14, Docker 8 CPU/11.67 GiB); no database writes this stage.
[Cleanup and resource evidence](../audits/current/evidence/commerce-integration/2026-11-04-latency-cleanup.json)
records PID/owner/parent/cwd/RAM, remaining protected processes, manual restart
requirements and all samples. The owner must settle protected background work,
then use the existing [controlled runbook](../launch/waves/W7-final-checks.md#latency-контролируемый-стенд-и-следующий-диагностический-шаг)
for three unchanged 50-bid runs. Docs links PASS (105 files), JSON/arithmetic/old
evidence hash PASS, diff check PASS; independent read-only review PASS.
No E2E rerun, push, merge, deploy, W6 or production action.

## 2026-11-03 — Latency preflight: ENVIRONMENT BLOCKED

**Needs verification.** Base `3d3b48a9`, initially clean. New acceptance run 1/2/3
**NOT RUN**: host 8 CPU/16 GiB, idle 65–71%; three 15s-spaced samples recorded
3361 swap-in pages (52.516 MiB/30s), compressor +344.766 MiB, swap-out delta 0;
occupied swap ~24.0 GiB. Active paging/desktop work prevents a controlled latency
claim; occupied swap alone is not the finding. No processes stopped/settings
changed. Disposable 55434 only: PostgreSQL 16.14; Docker 8 CPU/12529836032 bytes,
container quotas unset, snapshot 101.1 MiB/0.03% CPU. One synthetic `SELECT 1`
with temporary CONNECT-only role confirmed installed Prisma6.19.3 default pool
capacity 17; actual API pool wait was not measured. Role cleaned up.

[New preflight evidence](../audits/current/evidence/commerce-integration/2026-11-03-latency-preflight.json)
retains resource samples and old-evidence hash. Previous results unchanged:
correctness PASS3/3, p95 1831.173/1306.011/1348.044 ms, overall latency FAIL.
Those are previous measurements, not a new controlled result. Bounded source
analysis identified startup/lock helper/critical-section/present boundaries;
no avoidable API defect or cost breakdown proven, no optimization. Graph coverage
excludes this worktree; conclusions use source reads only. [Exact command, stand
requirements and bounded next diagnostic](../launch/waves/W7-final-checks.md#latency-контролируемый-стенд-и-следующий-диагностический-шаг):
`pnpm build:api`, await quiet preflight, then securely supplied 55434 URL and
`pnpm --filter @bidplace/api test:performance`; same three fresh processes/schemas,
50 concurrent bids, login/lot read outside timing, full body timed. If repeated
exceedance on that stand, instrument per-attempt startup/lock RTT/hold bounds and
attributed query/CPU/I/O aggregates; do not infer pure pool wait or API slowness
from backend queue counts. Runtime/E2E/locks/isolation/pool/retries/timeouts unchanged.
Independent read-only docs/evidence review PASS after qualifying lock-hold bounds
to confirmed successful commits. `pnpm docs:link-check` PASS (105 files), JSON/hash
checks PASS, `git diff --check` PASS. No new load run, build or E2E rerun; runtime
is unchanged. No deployment.

## 2026-11-03 — Reproducible commerce checks; latency gate still fails

**Partial.** Base `8a45ecba`; DEC-153/trading runtime unchanged. Permanent tests:
`apps/mobile/e2e/commerce-live.spec.ts` — UI fixed create/purchase/order/confirm;
UI auction bids/HTTP tick/order/refusal/next offer/UI accept/completion; real POST
success → lost response + failed read → preserved form/disabled POST → keyboard
recheck → one POST/one DB row. Fresh compiled API child and guarded 55434 schema
per test; own-schema cleanup also handles initialization/disconnect failures.
Listings-owner cleanup regression preserves the caller schema. Perf cleanup now
removes only its own bid counters. Existing contacts/report/admin owner specs are
reused. No new credentials or session artifacts; Turnstile script uses the existing
fixture, trading responses are real. [Commands/prerequisites](../launch/waves/W7-final-checks.md#task-1-четыре-замера).

Checks: API/web builds; API/mobile typecheck + lint without auto-fix; common-config
`.mjs` lint; perf units 4/4, DB-time units 14/14, recovery/session units 14/14.
`test:e2e:commerce-live`: 6/6 Chromium/WebKit. Listings/orders/reports/contacts
integration 91/91, then listings with cleanup regression 29/29. Unchanged full
application suites were not repeated. Independent read-only reviewer approved
final code, E2E safety, baseline time/session invariants and interpretation of
all results; no implementation blockers, no heavy checks run by reviewer.

`pnpm --filter @bidplace/api test:performance`: three independent 50-request
fixtures, fresh schemas/API processes, no overlapping builds/browser suites.
Node 22.20.0, pnpm 11.7.0, PostgreSQL 16.14; compiled Nest API/local test profile,
test Turnstile; host 8 CPUs/16 GiB; Docker 8 CPUs/12529836032 bytes, no container
quota. Login + one lot read outside timing, bid route cold, full body timed
(older 1517ms was headers-only); caches not flushed. Conditions saved before load,
SHA/script hash/all results + diagnostic: [evidence JSON](../audits/current/evidence/commerce-integration/2026-11-03-load.json).
Desktop background remained: preflight 63% idle; run load1 10.99/11.87/11.59.
Not a dedicated idle host or production evidence.

| Run | HTTP 200 / 409 BID_TOO_LOW | Network / 5xx | p50 / p95 / max ms | Price / bidCount / rows | Tick / orders | Correctness / latency | Exit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 26 / 24 | 0 / 0 | 1162 / 1831.173 / 1862 | 25500 / 26 / 26 | 200 / 1 | PASS / FAIL | 1 |
| 2 | 15 / 35 | 0 / 0 | 855 / 1306.011 / 1358 | 25500 / 15 / 15 | 200 / 1 | PASS / PASS | 0 |
| 3 | 23 / 27 | 0 / 0 | 831 / 1348.044 / 1381 | 25500 / 23 / 23 | 200 / 1 | PASS / PASS | 0 |

Overall correctness PASS; latency **FAIL**, exit 1. Threshold p95 ≤1500ms checked
without rounding; original correctness criteria/retries/timeouts unchanged.
UUID artifact directories prevent stale-result mixing. Separate instrumented
diagnostic (not a gate replacement): p95 1668.358ms, correctness PASS, 67 samples,
max 16 lock waiters/17 active; active tuple/transactionid wait samples 794/62 vs
WALSync 4. This locates the serialized product-lock queue, not an avoidable API
bug or cause of that particular exceedance. No speculative optimization. Latency
remains open pending controlled representative measurements/evidence for an owner
fix. W6, PITR, production Cron/mail, exact Figma/device gates remain separate.
No push/merge/deploy/production mutations. Documentation links/diff checked.

## 2026-11-03 — Commerce integration correction and live verification

**Partial.** Continued `fix/commerce-integration` from `40644f5a`, preserving its
11 uncommitted files and suspended-author/load-check fixes. Supersedes earlier
time/recovery claims below. `DEC-153` / [COMMERCE §3](../launch/COMMERCE.md#3-лот)
own the explicit start contract: `CreateListingRequest`, `listingSchedule`,
API client and `createLotRequest` now separate server-timed duration from fixed
scheduled instants. No persistence migration; release API → UI. Legacy format
remains accepted with intentional changed behavior for passed auction starts;
fake-date clients require an update. `useCreateListing` owns fresh-read recovery,
blocks POST while uncertain, preserves the form and rejects stale account/work/
generation responses. Found sales are never attributed to the failed POST.
`ProductScreen` compares profile IDs and binds the profile to the current user.

Checks on Node 22.20.0: API units 1156, mobile 1363, contracts 111, API client 59,
load-check units 3 passed. API/mobile dependency-graph typecheck, API/web builds,
API/mobile and contracts/client/perf lint (no auto-fix) passed. Web dotenv loading
was disabled. Real integrations used only disposable `127.0.0.1:55434/bidplace_integration`,
new schemas and temporary restricted roles: 200/201 passed in the 11-file run;
the calendar-aged attention fixture was corrected, then its package passed 11/11.
Actual lock waits cover immediate 1/14 days and expired explicit/legacy starts.
Earlier failures: one image-processing timeout under concurrent full suites
(23 passed alone, then full API passed with two workers); a purchase setup hook
hit 10s during competing builds (passed in the final integration run); two stale
conflict-message expectations were aligned with unchanged HEAD behavior,
preserving dialog/retry checks. No thresholds, retries or timeouts were relaxed.

Live harness `/private/tmp/commerce-resume-live.spec.ts` passed: fixed create →
purchase → contacts → report → admin decision → completion; auction → bids →
HTTP tick → order → refusal → next bidder → accept → completion. Chromium/WebKit
filled contacts/order/admin screens at 390/1024/1440. A real successful POST with
lost response + failed GET preserved the form; keyboard recheck found the sale
with one POST/one row, also reachable at 390×560/200% zoom. Persistent profile-ID
browser regression: 2/2. Live `parallel-bids.mjs` exited 0; one measured run had
33×200 + 17×409 `BID_TOO_LOW`, no network/5xx, matching price/bid count and one
order after HTTP tick; p50/p95/max 966/1517/1572ms. Local latency does not prove
the production 1.5s gate. Evidence: `/private/tmp/commerce-resume-evidence`.

The earlier 5432 report below and helper default are configuration/report evidence,
not a reconstruction of all previous SQL. No 5432 test was repeated. W6 consent,
PITR, production Cron and mail remain release blockers; exact Figma parity and
physical-device acceptance stay unverified. No env/secret files, reset, push,
merge, deploy or production migrations. Ownership stays in existing contracts,
service and hook; no operation store or duplicated commerce rules. Final scoped
review found no remaining blocker. `docs:link-check` passed 105 files;
`git diff --check` passed.

## 2026-11-03 — Commerce wave integration

**Partial.** `fix/commerce-integration` contains #88 `c0fb2494`, #89 `109fec02`, #90 `7ecc178a` (ancestor of #91), #91 `f5e5c64b`, #92 `158ec56c`, #93 `7d2bbdfe` (ancestor of #94), and #94 `d461f493`. Source branches were not rewritten.

`listingSchedule` keeps the requested auction span. A start that is not after the database clock is `LIVE` at that clock, and `endsAt` is that clock plus the span (1–14 days). Immediate fixed and auction-now requests send `2000-01-01T00:00:00.000Z` plus that length, so request delay and a device clock ahead or behind do not shrink the auction or schedule a fixed price. A chosen future auction still sends that Europe/Minsk instant. The fixed-price offset of five seconds is gone.

`sellerCommerceAccess`: `APPROVED` can view and start a sale; `SUSPENDED` can view existing sales only. «Продаю» stays visible. Offer-next and relist stay hidden. `assertApprovedSeller` still returns 403 for offer-next. Complete and fail of an existing order are unchanged.

`scripts/perf/bid-load-check.mjs` makes `parallel-bids.mjs` exit non-zero on a network or unexpected HTTP result, a tick other than 200, an order count other than one after an accepted bid, or a mismatch of price, live bids, and `bid_count`. `BID_TOO_LOW` and `conflict` stay allowed refusals. The script still accepts only loopback `127.0.0.1:55434/bidplace_integration`.

A purchase opens `/account/orders/:publicId` only when that response still belongs to the current viewer. Missing contacts open `/account/contacts?redirectTo=` and do not buy. Attention `CONTACTS_REQUIRED` without an order returns to `/account/deals`. An order conflict refreshes that order only while the same viewer still owns the screen.

`DEAL_RULES_NOT_ACCEPTED` is still not thrown by any API service. W6 consent is not implemented. F4–F10 and admin commerce stay NEEDS-FIGMA. This is not completed W4 or W7.

Checks on this tree, Node 22.20.0: eslint on the touched files exited 0; mobile commerce specs 59 passed (5 files, including `LotPanel`); listings service spec 9 passed; `commerce-listings` and `commerce-orders` integration 72 passed on local `127.0.0.1:5432/bidplace_integration`; `bid-load-check.spec.mjs` 3 passed. Chromium and WebKit `commerce-lot` (390/1024/1440, one purchase to the order URL, contacts button focus) 6 passed against mocked `/api`, because `prepare.mjs` runs `prisma migrate reset` on `bidplace_e2e` and that reset was not run. `pnpm docs:link-check` passed (105 files). `git diff --check` passed. API `tsc --noEmit -p tsconfig.typecheck.json` and mobile `tsc --noEmit` exited 0. `EXPO_NO_DOTENV=1` `build:web` exported `apps/mobile/dist`. `parallel-bids.mjs` was not executed. PITR, Cron, mail, and Cloudflare were not run. No push, merge, or deploy.

## 2026-11-02 — Sales launch checklist

**Partial.** The only sales-launch checklist is `docs/ops/00-RELEASE-AND-BACKUP.md` («Запуск продаж»). The PITR baseline is the read-only snapshot at restore time `T`, including order/bid/listing connectivity. Commerce mail follows COMMERCE §9. The Cron test expects close, order and buyer mail within 10 minutes of `endsAt`, with heartbeat recorded separately. Live `GET /api/health` and `/api/health/ready` returned 200 with database ok at 2026-11-02T21:14:40Z. Public tick returned JSON 404 with `x-powered-by: Express`, which differs from the Worker empty 404; that single GET is not evidence of a tick run. Restore, mail, Turnstile, Cron and ★ values were not run. W6 consent stays a separate gap. No cloud mutation.


## 2026-11-02 — W3 commerce races and preliminary W7 Task 1

**Partial.** `commerce-races.integration.spec.ts` now covers a concurrent same bid key, the same key with a different amount, an in-flight purchase replay, purchase key reuse, and accept versus offer expiry. A later close tick still returns 0. Ban versus hold, admissible-bid recompute, one open order, and two-tick uniqueness stay in the existing specs. `runTransaction` maps Prisma `P2028` whose message contains `Unable to start a transaction in the given time` to 409 `conflict` and does not retry it. Other `P2028` messages stay unexpected errors. This is not final W7.

Local measurements used disposable Postgres `127.0.0.1:55434/bidplace_integration`, base `14256245`, Node 22.20.0, and pnpm 11.7.0. Load average was about 18–33 on 8 CPUs and 16 GB, so latency is contaminated and is not production evidence. Production-profile cold start of `GET /api/works/aliceGlass1`: 5552 ms, 1274 ms, 790 ms. The first run is above 5s and below 8s. Later runs are warm process caches. Cloudflare cold start is **NOT RUN**. Fifty HTTP bids, after separate logins: 31×200, 13×409 `BID_TOO_LOW`, 6×409 `conflict`, 0×5xx. Live rows 31, `bid_count` 31, and `current_price_minor` 22500 matched the highest stored admissible bid. The close tick returned 200 and created one order. p50 5730 ms, p95 8214 ms, max 8453 ms, so the 1.5s line is not met here. The same shape returned 4×500 `internal_error` before the mapping. `scripts/perf/parallel-bids.mjs` repeats that check on the disposable database only. Rerun on 2026-11-03, load average about 13–18: cold start 1991 ms, 648 ms, 639 ms, all HTTP 200; fifty bids 16×200, 34×409 `BID_TOO_LOW`, 0×5xx, `bid_count` 16, price 25500 matching the highest stored bid, one order, p50 891 ms, p95 1360 ms, max 1391 ms. The 1.5s line is met on that local run. Load stayed above the CPU count, so this is still not production evidence.

`pg_stat_statements` on 9 approved products and 0 orders, anonymous public reads: `GET /api/works` 11 statements at limits 9, 20, and 100 (12 once at limit 1); `GET /api/authors` 6 at limits 1, 20, and 100; `GET /api/portfolio/home` 35; `GET /api/works/aliceGlass1` 24; `GET /api/works/aliceGlass1/lot` 6. Authenticated empty orders were 5 statements; attention was 9. The count does not grow with page size. Three `EXPLAIN ANALYZE` plans were sub-millisecond: the work page seq-scans `seller_profiles` (5 rows) and `users` (6 rows) and index-scans products and revisions; the author page seq-scans those same small tables; a product read is one row. Those seq scans are not a missing-index defect on this dataset. Home and work detail stay above 10 statements because they compose several reads. No query or cache change. Lighthouse mobile and browser first paint are **NOT RUN**: no production web build and no `lighthouse` CLI, on a saturated machine.

Checks: API typecheck passed; `eslint .` in `apps/api` passed; unit specs 1146 passed in the full run, then the three load-failed files (`antifraud-boundary`, `turnstile-verifier`, `media-pipeline`) passed 35/35 alone; commerce races/bids/purchase/tick integration 85 passed; `pnpm docs:link-check` passed. Independent review of the bid run is **REVIEW NOT RUN**. UI and consent from other windows are outside this verification.


## 2026-11-02 — W4 admin deal operations

**Partial.** `/admin/commerce` lists open reports without deal contacts, attention orders with both parties' contacts, orders unmarked for 72 hours, and antifraud holds. Actions use the existing admin API: resolve a report, void a strike, set `COMPLETED` or `FAILED`, ban, remove a listing, release a hold, read health, and retry failed mail. `packages/api-client` `admin.releaseHold` calls the existing `POST /api/admin/users/:id/release-hold`. Weekly sales figures are not on this screen. A signed-in non-admin is sent to `/`. The admin commerce cache is removed on logout. Existing server 401/403 tests for health, retry, release-hold, and attention were not edited. Checks here: mobile `tsc --noEmit` and eslint on the touched files exited 0; mobile vitest for the commerce actions, query cache, admin gate, and moderation screen — 38 passed; api-client release-hold — 1 passed; `EXPO_NO_DOTENV=1` `build:web` exported `apps/mobile/dist`; `docs:link-check` passed 105 files. A production bundle without `EXPO_PUBLIC_API_URL` does not mount, so the filled screen was not opened in a browser. Keyboard and 390/1024/1440 of that screen were not run. No admin mock: NEEDS-FIGMA.

## 2026-11-02 — Deal contacts read and settings

**Partial.** `GET /api/me/contacts` is on `ContactsController` with the existing session and verified-email guards, `private, no-store`, and `userContactsResponseSchema`. `users.phone` is not a deal contact. `PUT` still requires a session authenticated within five minutes. `api.commerce.getContacts` / `updateContacts` accept cancellation. `/account/contacts?redirectTo=` loads that payload; empty fields submit null; omitted fields are not sent. A 401 on save opens the existing login and returns to the form. Account switch remounts the form and aborts the save. Outbid email rolls back on failure. Support has no public `SUPPORT_TELEGRAM_URL` / `SUPPORT_EMAIL` delivery, so the settings row is text only. F9 and the switch off-state stay NEEDS-FIGMA. Window 1 owns the lot CTA; the return contract is `/account/contacts?redirectTo=<safe internal path>`, default `/account/settings`. Checks: contacts integration 3 passed; api-client 55 passed; mobile contact/cache specs 20 passed; mobile `tsc --noEmit` and API `tsc --noEmit -p tsconfig.typecheck.json` exited 0; mobile eslint on the touched files exited 0. Browser and web export are not in this entry yet.

## 2026-11-02 — W4 Task 6 deals hub and order card

**Partial.** `/account/deals` lists «Покупаю» and, for an approved seller, «Продаю». Open and closed orders come from `GET /api/me/orders?role&state`. That response has no page or cursor, so the screen renders the full list and does not invent a pager. Attention is a section from `GET /api/me/attention`, not the global dot. `CONTACTS_REQUIRED` has no link. `/account/orders/:publicId` opens from the hub, from a row, and from a purchase that still belongs to the current viewer. The card shows the work snapshot, amount, deal code, deadlines from the detail, and contacts only when the detail includes them. The author note is shown only for `role === 'seller'`. `ACTIVE` is «Ждёт связи», not «Продано». Buyer accept and decline, buyer refusal with the strike warning and `confirm: true`, seller complete and fail, offer-next, relist through `/product/:workPublicId?sell=1`, and report are mounted. Offer-next has no candidate flag; the server can return `NO_NEXT_BIDDER`. There is no receipt button because W5 export is absent. Support controls render only when `EXPO_PUBLIC_SUPPORT_TELEGRAM_URL` is https or `EXPO_PUBLIC_SUPPORT_EMAIL` is set. `DEAL_RULES_NOT_ACCEPTED` is shown only if the server returns it; W6 consent is not a trading gate here. Draft PR #88 adds `/account/contacts` and is not linked, because that route is not on this branch. F5–F10 geometry is NEEDS-FIGMA. Real fixed-purchase, auction, refuse, and contacts chains were not run. Physical device is NEEDS DEVICE VERIFICATION. Checks are the Task 5 run on the parent: mobile unit 1334 passed, typecheck, `eslint .`, web export, and Chromium commerce-lot 13 passed. This branch adds the hub and card on that tree.

## 2026-11-02 — W4 Task 5 create and cancel a lot

**Partial.** An author can open «Выставить на продажу» from an empty lot on the work page and from a cabinet card. `CreateLotSheet` posts `createListing` with the work uuid, not `publicId`. The form uses `createListingRequestSchema`: BYN or RUB, integer minor units, contact window 1/6/24/48/72 (default 24), auction length 1–14 days. Fixed `startsAt` is five seconds before the device clock so a skewed server clock still counts as “now”. Auction “now” uses the device clock. A chosen start is read as Europe/Minsk (UTC+3). The sheet shows the work, the price or start price, and the currency before submit, and it does not edit an existing lot. `cabinetListOffer` disables hidden, unapproved, and suspended works. Sold and an open listing are not on the cabinet DTO; the server answers those. «Снять с продажи» is mounted only when `cancel-lot` is enabled. An auction with bids stays the text «Аукцион со ставками снять нельзя.» Create has no idempotency key. A double press sends one request. A lost success retries; `PRODUCT_IN_SALE` refreshes the captured work and is not treated as a new success. A late response after an account switch does not invalidate the other account. A purchase that still belongs to the current viewer leaves the deal-code panel and opens `/account/orders/:publicId`. F4 geometry is NEEDS-FIGMA. Contacts stay unmounted; draft PR #88 has the route and is not on this branch. Checks: mobile unit 1334 passed; mobile typecheck and `eslint .` exited 0; `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist`; Chromium `e2e/commerce-lot.spec.ts` 13 passed, including one purchase that leaves the work URL. That config is Chromium only. No database setup. Not a completed sale screen.
## 2026-11-02 — Author onboarding entry navigation

**Partial.** `authorProfileDestination` in `use-seller-capability.ts` owns query-aware profile destinations. `header-chrome.ts` and `use-app-navigation.ts` reuse it for plus/footer: only confirmed absence opens intro; loading/error stay on the profile; suspended authors go to the cabinet and approved creation still goes to `/products/new`. Guest plus retains creation intent through `/products/new?entry=create`; this temporary resolver redirects by the same owner before mounting an editor, preserving it through later background query errors. Footer author entry retains onboarding in `redirectTo`. Paused first queries stay unknown. Parameterized owner tests and `e2e/navigation.spec.ts` cover statuses, absence, errors, guest continuation, Back and one-time intro. Chromium/WebKit routing matrix: 32 passed; mobile units: 1228 passed; owner routing/query tests: 43 passed. Typecheck, lint and web export passed. Physical iPhone acceptance remains NEEDS DEVICE VERIFICATION.

## 2026-11-02 — Touch web input typography

**Partial.** `apps/mobile/global.css` centralizes 16px touch browser fields without changing desktop/native tokens, OTP typography, viewport limits or gestures. `e2e/figma-text-field-focus.spec.ts` checks actual auth/profile sizes, browser control kinds, OTP, overflow and form reachability on touch and desktop. Physical iPhone focus/keyboard behavior remains **NEEDS DEVICE VERIFICATION**; Chromium/WebKit touch/desktop checks: 8 passed; mobile units: 1211 passed; typecheck, lint and web export passed.

## 2026-11-02 — W4 Task 4 bid, purchase, and bid history

**Partial.** A live buyer can open «Сделать ставку» or «Купить» from `LotPanel`. `BidSheet` steps by `bidStepMinor`, asks for a second press above twice the server minimum, and sends `placeBid` with one idempotency key until the amount changes or the bid is accepted. `PurchaseDialog` sends `purchase`, shows the deal code, and does not open an order card. `BidHistorySheet` reads `listBids`. Sign-in and email verification return to `/product/:publicId`. A lost response keeps the key. A late success does not land on another user or work. `BID_TOO_LOW`, `LISTING_NOT_OPEN`, and `LISTING_CHANGED` refresh the lot through `invalidateWorkSurfaces`. Author cancel, contacts, and the order route stay unmounted (Tasks 5, 7, and 6). The auction timer reads «Закончится через …». Checks: commerce/work/error specs 111 passed; mobile typecheck and `eslint .` exited 0; `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist`; Chromium `e2e/commerce-lot.spec.ts` 12 passed, then the purchase case passed. `pnpm docs:link-check` passed (105 files). No database setup. Not a completed sale screen.

## 2026-11-02 — W4 Task 3 author cancel and extension hint

**Partial.** `actionOf` keeps `cancel-lot` for the author on `SCHEDULED` and `AWAITING_CLOSE` when `bidCount` is 0, matching `canAuthorCancel` for an open stored status. A buyer `LISTING_NOT_OPEN` on those phases still has no buy or bid. An auction with bids stays locked with «Аукцион со ставками снять нельзя.» The cancel control is not mounted (Task 5). The extension line lasts 5s of device time (`LOT_EXTENSION_HINT_MS`); the brief does not set a duration. The same `endsAt` does not restart it. The screen stays NEEDS-FIGMA and NEEDS-DECISION. Tasks 4–11 stay Not implemented. Checks: commerce/work/error specs 103 passed; mobile typecheck and `eslint .` exited 0; `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist`; Chromium `e2e/commerce-lot.spec.ts` 11 passed. No database setup.

## 2026-11-01 — W4 Task 3 scheduled poll and stale portfolio

**Partial.** A scheduled start farther than 2_147_483_647 ms no longer overflows `setInterval`. The same `refetchInterval` waits at that cap, then for the remaining time until `startsAt`. `CANCELLED` and unmarked `ENDED` lots stay on the portfolio. A failed background refetch of that saved lot shows «Данные продажи устарели.» and «Повторить», without price or sale actions. The screen stays NEEDS-FIGMA and NEEDS-DECISION. Tasks 4–11 stay Not implemented. Checks: commerce/work/error specs 77 passed; mobile typecheck and `eslint .` exited 0; `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist`; Chromium `e2e/commerce-lot.spec.ts` 9 passed, including a 30-day scheduled lot with no second poll in 8s and retry recovery for `CANCELLED` and `ENDED`. No database setup.

## 2026-11-01 — W4 Task 3 lot panel

**Partial.** The work page reads `GET /api/works/:publicId/lot` through `useLot` (`apps/mobile/src/features/commerce/use-lot.ts`) and `commerceKeys.lot(publicId, viewerId)`. `presentLot` in `lot-view.ts` derives the visible state from `effectiveStatus`, `mark`, `serverNow`, and the viewer already on the payload. `LotPanel` shows price, timer, badges, a blocked-buyer reason, and retry. `useNow` runs only inside that panel for a live auction. The work query is unchanged. «Как проходит сделка» replaces the payment stub and appears only for an open sale; `tab=delivery` is cleared when that sale is known to be gone. `payment-delivery-stub.ts` is deleted. Checks: commerce/work/error specs 66 passed; mobile `tsc --noEmit` and `eslint .` exited 0; `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist`; Chromium `e2e/commerce-lot.spec.ts` via `playwright.commerce-lot.config.ts` 6 passed, including at most 7 `/lot` requests in 60s, a 3s final window, no poll while hidden, and 390/1024/1440 without horizontal overflow. `pnpm docs:link-check` passed. No database setup.

Not mounted, and not a completed screen: «Купить», «Сделать ставку», «История ставок», вход, подтверждение почты, контакты, «Выставить» / «Снять». `describeBuyer` does not return `BUYER_CONTACTS_REQUIRED` or `BUYER_ORDER_LIMIT` on the lot viewer. A null lot does not prove the viewer is the author. Exact 390/1024/1440 lot geometry and F7 are NEEDS-FIGMA. Tasks 4–11 stay Not implemented.

## 2026-11-01 — W4 settings switch web accessibility

**Partial.** `SettingsRow` toggle on web now sets `aria-checked` and activates Space once without scrolling. Enter and click stay on `Pressable`. `[role='switch']` uses the shared focus outline in `apps/mobile/global.css`. Native `accessibilityState` is unchanged. Off, disabled, and black switch colors, and `StatusBadge`, stay NEEDS-FIGMA. Local: `SettingsList.web.spec.ts`, `SettingsList.spec.ts`, and `StatusBadge.spec.ts` — 15 passed; mobile `tsc --noEmit` and `eslint .` exited 0; `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist` with `[role=switch]:focus-visible`. Chromium loaded `global.css`: light outline `rgb(18, 18, 18)`, black `rgb(255, 255, 255)`, both solid 2px with offset 2px. `e2e/theme-computed-focus.spec.ts` was not run against `/login`. W4 screens (Tasks 3–11) stay Not implemented.

## 2026-11-01 — W4 Task 2 UI primitives

**Partial.** `SettingsRow` in `apps/mobile/src/components/figma/SettingsList.tsx` accepts `toggle` and keeps the previous button row when `toggle` is absent. The switch is role `switch`, named by the row label, 36×20 with a 16×16 thumb (Figma `7008:15192`, on state). `StatusBadge` in `apps/mobile/src/components/ui/StatusBadge.tsx` is a caption label in `neutral` / `accent` / `success` / `danger`. No status-badge frame exists, so that visual is NEEDS-FIGMA. Tests: `SettingsList.spec.ts`, `StatusBadge.spec.ts`. W4 screens (Tasks 3–11) stay Not implemented. Adult-content settings were not added.

## 2026-10-31 — W4 Task 1 foundation fixes

**Implemented** for these four helpers only. W4 screens (Tasks 2–11) stay Not implemented.

`parseMoneyInput` in `apps/mobile/src/lib/money.ts` builds minor units from the whole and fractional digit strings and returns `null` above `Number.MAX_SAFE_INTEGER`. `money.spec.ts`: `90071992547409.90` is `9007199254740990`, `90071992547409.91` is the max safe integer, `90071992547409.92` and 307 nines are `null`. `BUYER_BLOCKED` in `apps/mobile/src/lib/api-error-messages.ts` is «Ставки и покупки для вашего аккаунта ограничены.» (`api-error-messages.spec.ts`); the code still covers antifraud, a ban, and two strikes. `useNow` samples the clock when it turns on (`use-now.spec.ts`). A late lot or contacts response from session A does not replace session B (`query-cache.spec.ts`); `authEpoch` was not rewritten.

Local checks on `fix/w4-foundation-review`: the helper specs plus logout, refresh, draft save, and profile submit — 13 files, 177 passed. Mobile `tsc --noEmit` and `eslint .` exited 0. `EXPO_NO_DOTENV=1 pnpm --filter @bidplace/mobile build:web` exported `apps/mobile/dist`.

## 2026-10-31 — New-account bid burst

**Implemented.** `NEW_ACCOUNT_MAX_AGE_MS` and `isNewAccount` in `apps/api/src/antifraud/antifraud.policy.ts`. When `detectBidBurst` matches, `FraudSignalsService.recordBidSignals` writes `BID_BURST` and, if `User.createdAt` is younger than 24 hours at the transaction `bidCreatedAt`, also `NEW_ACCOUNT_BURST`. Both signals and the single `FRAUD_REVIEW` hold share the bid transaction. The current bid stays accepted; the next bid is `BUYER_BLOCKED`. An older account still records only `BID_BURST` and is not held for that one series. Tests: `antifraud.policy.spec.ts`, `commerce-bids.integration.spec.ts`.

## 2026-10-31 — Work deletion

**Implemented locally / live Needs verification.** `Product.deletedAt`, `ProductsController.remove`, `product-publication.ts`, read filters and `MediaLifecycleService` implement the W6 tombstone path; `product-delete.integration.spec.ts` and `media-lifecycle.integration.spec.ts` cover owner access, sale guards, races, retained order cover, cleanup and purge retry. Public JSON edge cache TTLs for works, authors, portfolio home and facets are 30 seconds (`deploy/cloudflare/src/router.ts`, `router.spec.ts`); live R2/CDN behavior remains unverified. Scoped final independent re-review is pending.

2026-10-31 review fixes: order covers use the published revision and remain available to order participants after later publication; deletion excludes approval events from active funnel counts without deleting audit history. Real order and media cleanup regressions were added; independent re-review remains pending.

| Область | Статус и основание |
| --- | --- |
| Portfolio discovery, author/Work lifecycle и moderation | Implemented для проверенного локального среза: `portfolio`, `products`, `sellers`, `admin-moderation` в `apps/api/src`; revision/public guards и HTTP/media tests. Live acceptance остаётся отдельной. |
| Auth и согласие | Partial (PR #58 синхронизируется и проверяется): серверные сессии, email-code/OIDC и proof до создания пользователя добавлены локально; полная CI-приёмка текущего merge ещё не завершена. Сохранены: одно явное подтверждение (DEC-124/125), атомарный User+evidence, lazy legal GET не блокирует регистрацию; приёмка. Это не юридическая готовность пакета. |
| Author Story / каталоги / история Work | Implemented для проверенного client/API cutover: `use-product-story-editor.ts` вызывает `api.products.replaceCreation`, `ProductsController` → `ProductsService.replaceCreationStory`, revision-owned blocks; UI completion, review. Архивное «B6 не начат» — исторический checkpoint. |
| Responsive UI, account/settings, author/header/footer | Partial: реализация и browser evidence есть; настройки имеют исключённое смещение заголовка, физические устройства/zoom и точный desktop parity не закрыты. [Design status](../design/04-DESIGN-STATUS.md). |
| Фото Work и автора (DEC-131/132) | Partial: `ImageProcessor`/Sharp и пофайловый upload объединены с release wizard; local verify/media E2E прошли. Live R2/CDN, устройства и Figma новых статусов — Needs verification. |
| Удаление своей Work (DEC-123) | Implemented локально / live Needs verification: `DELETE /api/products/:id`, `Product.deletedAt`, история заказов, отзыв медиа и гонки покрыты API integration tests; публичный JSON edge cache ограничен 30 секундами. Live R2/CDN behavior остаётся Needs verification. |
| Legal / операции / live abuse protection | Partial / Needs verification: [legal owner](../legal/00-FINAL-LEGAL-AUDIT.md), [operations](../ops/00-RELEASE-AND-BACKUP.md), [release gates](../audits/current/12-PORTFOLIO-MVP-RELEASE-AUDIT.md). Локальные tests не доказывают SMTP delivery, production Turnstile или CDN purge. |
| Commerce, избранное/подписки, смена email/password из settings | Partial: the 2026-10-31 W3 rollup is Implemented locally where its tests exist (listings, bids, purchase, orders, tick, reports, attention, favorites, outbox, API client). Trust signals on the author order card and admin order/report views stay Partial. `SUPPORT_TELEGRAM_URL` / `SUPPORT_EMAIL` stay NEEDS-DECISION. The DEC-152 seller gate is Implemented: a banned account cannot open a new bid, purchase, or order, and a due auction ends `ENDED` with no order. Settings email/password stay Not implemented. |

## 2026-10-31 — W3 commerce backend

Server sales on this branch. **Implemented** locally only where a test exists: contracts `packages/contracts/src/commerce.spec.ts` and migrations `20261030130000_commerce_v2`, `20261030180000_order_purchase_idempotency`, `20261030190000_order_failed_by`; pricing and transitions `auction-pricing.spec.ts`, `listing-state.spec.ts`, `order-state.spec.ts`; listings and `dbNow` `commerce-listings.integration.spec.ts`, `db-now.spec.ts`, `listings.service.spec.ts`, `product-write-guard.spec.ts`; bids `commerce-bids.integration.spec.ts`, `ban-void.spec.ts`, `antifraud.policy.spec.ts`; purchase `commerce-purchase.integration.spec.ts`; orders, contacts, and strikes `commerce-orders.integration.spec.ts`, `trust-signals.spec.ts`; tick `commerce-tick.integration.spec.ts`; reports `commerce-reports.integration.spec.ts`; attention and favorites `commerce-attention.integration.spec.ts`, `favorites.integration.spec.ts`; outbox `notification-outbox.spec.ts`, `notifications.integration.spec.ts`; races `commerce-races.integration.spec.ts`; API client `packages/api-client/test/commerce.test.ts`. Per-route behavior is the 2026-10-30 and 2026-10-31 entries below. Client sale UI is W4 and is not this entry.

**Partial:** `GET /api/admin/users/:id` trust counts (`trust-signals.spec.ts`). The author order card and the admin order and report views still do not return those signals (COMMERCE §7).

**NEEDS-DECISION:** `SUPPORT_TELEGRAM_URL` and `SUPPORT_EMAIL` are not read by `apps/api/src/core/config/env.ts`, notification templates, or the web build. They were not added to the container contract or `EXPO_PUBLIC_*` wiring. COMMERCE §8 and [ENVIRONMENT](../ops/ENVIRONMENT.md) still name them as the future support link and mailbox.

**Implemented:** DEC-152 seller gate. `sellerMayAcceptOrders` (`apps/api/src/sellers/seller-capability.ts`) is true only for `users.status = active` and `SellerProfile.status = APPROVED`. `CommerceGuards.sellerMaySell` reads both after `AntifraudService.lockUsers`. A banned seller's new bid or fixed purchase is `LISTING_NOT_OPEN`. `offerNext` throws the approved-seller `ForbiddenException`. The close tick still sets the listing `ENDED` and creates no order; when a bid exists it does not send `AUCTION_ENDED_NO_BIDS`. An existing `ACTIVE` order stays. `SellerProfile` `SUSPENDED` stays a separate author status. User status stays `active|banned`. Test: `commerce-seller-ban.integration.spec.ts`.

**Needs verification before production migrate:** `20261030130000_commerce_v2` drops the baseline `orders`, `bids`, `auction_rules`, `listings`, and `phone_verification_codes` tables and the `seller_profiles.handoff_*` columns. Production emptiness is not proven. Deploy must stop unless those counts are zero. The migration SQL stays as applied locally.

**NEEDS-DECISION:** admin `FAILED` → `COMPLETED` returns `PRODUCT_IN_SALE` while the work has a `SCHEDULED` or `LIVE` listing (stricter than COMMERCE §6.1; orders entry). RFC §14's fail-closed capability is the pre-W3 runtime the RFC header already scopes that way. Live SMTP, Cron, and production remain Needs verification.

## 2026-10-31 — Commerce API client

**Implemented** locally. `createApiClient().commerce` (`packages/api-client/src/commerce.ts`) calls the COMMERCE §12 routes that exist on the API. Success bodies use the exported contract schemas. The caller passes `idempotencyKey` on bid and purchase. Favorites add and remove expect HTTP 204. `POST /api/admin/users/:id/ban`, `GET /api/admin/health`, `POST /api/internal/tick`, and `POST /api/admin/notifications/retry-failed` were not on `createAdminClient` or `createAuthClient`, so this client owns them. Created listing, author cancel, admin remove, place bid, purchase, admin health, tick, and notification retry have no exported response schema; the client parses those bodies with local strict schemas. Tests: `packages/api-client/test/commerce.test.ts` (place bid, order list, favorite).

## 2026-10-30 — Attention lists and favorites

**Implemented** locally. `GET /api/me/attention` returns `attentionResponseSchema` items in kind order `OFFER`, `ACTIVE_ORDER`, `OPEN_REPORT`, `AUCTION_CHOICE`, `CONTACTS_REQUIRED`. Those names are the Task 1 contract; the brief's longer aliases are not the API values. `OFFER` is the buyer's `OFFERED` orders. `ACTIVE_ORDER` is the seller's `ACTIVE` orders (the author still has to mark the deal), not the 72-hour threshold, and the buyer does not see it. `OPEN_REPORT` is both parties of an order with an `OPEN` `ORDER` report. `AUCTION_CHOICE` is the seller's ended auction with a buyer-fault `FAILED` order, no `OFFERED` or `ACTIVE` order on that listing, and no later listing on the work; the item points at the latest `FAILED` order. A fixed-price failure is not a choice. An open next offer or a newer listing clears it. `CONTACTS_REQUIRED` is one item with null ids when `AntifraudService.hasBuyerContact` is false, and it is omitted for an admin. The user payload has no contacts. `GET /api/admin/attention` is `AdminGuard` and `adminAttentionResponseSchema`: `reportedOrders` and `unmarkedOrders` are `orderDetailSchema` (both parties' contacts, even when `showContactsToBuyer` is false), and `blocks` are `adminUserSchema` rows for users with `releasedAt` null holds from `AntifraudService.listActiveHolds` (email, no deal phone). Unmarked means `ACTIVE` and `activatedAt <= dbNow() - 72h`, computed in that read, not a tick job. `PUT`/`DELETE /api/works/:productId/favorite` are idempotent (`createMany` `skipDuplicates`, `deleteMany`). `PUT` is only a public catalog work (404 otherwise). `DELETE` is any existing product. `GET /api/me/favorites` uses catalog `page`/`limit` and `portfolioWorksResponseSchema` through `toPortfolioItem` and `toPortfolioWorkItem`. A hidden work leaves the row and drops off the list. Personal responses are `Cache-Control: private, no-store`. Anonymous is 401; a non-admin on the admin route is 403. Tests: `commerce-attention.integration.spec.ts`, `favorites.integration.spec.ts`.

## 2026-10-30 — Order reports

**Implemented** locally. `POST /api/orders/:publicId/reports` is a participant of an `ACTIVE` order, or of a `COMPLETED`/`FAILED` order within `COMMERCE_LIMITS.reportWindowDays` (14 days, inclusive of the close instant). A stranger gets 404. A second `OPEN` report from the same participant is 409 after a pre-check under the product lock. The other party gets `ORDER_REPORTED` (`orderPublicId`, `reportId`, `workTitle`) with no complaint text and no contacts. `@RateLimit` `commerce:report` allows 5 reports per user per hour; the 6th is 429 and the counter is in PostgreSQL. An open buyer report keeps that seller-marked strike out of `getTrustSignals`. `GET /api/admin/reports` returns `adminReportSchema` (`orderPublicId`, reporter, buyer and seller user ids, `adminNote`) with no contacts, and `POST /api/admin/reports/:id/resolve` requires an admin. Resolve requires `adminNote` (400). `UPHELD` requires `faultSide`; `REJECTED` rejects one. An optional `orderAction` calls `commitOutcome` in the same transaction. The report update is `updateMany` where `status = OPEN`. The same decision is 200 and does not write again. A different decision is 409. `UPHELD` does not void a strike; void-strike stays a separate admin action. `UPHELD` with author fault increments `upheldReportsAgainst`. Launch targets stay `ORDER`. Tests: `commerce-reports.integration.spec.ts`.

## 2026-10-30 — Commerce tick jobs

**Implemented** locally. `CommerceTickService` registers `commerce.activate`, `commerce.close`, `commerce.offers`, and `commerce.reminders`. Each run takes at most 50 rows and one Read Committed transaction per row: product lock, then `AntifraudService.lockUsers` when user rows change, then `dbNow(tx)`, then a conditional update (`count === 1`). Due `SCHEDULED` listings become `LIVE`. A `LIVE` auction whose effective state is `AWAITING_CLOSE` becomes `ENDED`. The winner is the highest non-voided bid (`rankBidders`); close does not skip a held or strike-blocked leader. A ban already voids that bidder's bids, so those bids are not ranked. That winner gets `createOrder` (`AUCTION_WIN`, `ACTIVE`) when `sellerMaySell` is true. A banned seller still ends `ENDED` with no order, and a bid does not send `AUCTION_ENDED_NO_BIDS`. No non-voided bid leaves no order and an author letter `AUCTION_ENDED_NO_BIDS`. The winner's author letter is `AUCTION_ENDED` («Аукцион завершён»), not reserved `LISTING_SOLD`. `offerNext` still skips held and strike-blocked bidders, as built for the orders task and required by COMMERCE §4.5. `expireOffered` applies system `OFFER_EXPIRED` through `assertOrderTransition`, does not build the order card, and does not fail an `ACTIVE` order. Reminders queue `CONFIRM_DEAL_REMINDER`: `slot` `24h` then `48h`, except when `sellerRemindersSent` is 0 and 48h is already due, which sends only `48h` and sets the counter to 2. The 72h admin list is not a job. One failed record is logged with the job name, record id, and error name and message, and the rest of the batch still runs; the job then throws once with the failure count. A thrown job stays failed and does not move `TickService.lastSucceededAt()`, which `GET /api/admin/health` returns as `lastTickAt`. Tests: `commerce-tick.integration.spec.ts`.

## 2026-10-30 — Orders, contacts, strikes

**Implemented** locally. `GET /api/orders/:publicId` is the order card: buyer, author, or active admin, otherwise 404, including a deal code in the path or `?dealCode`. Contacts and the seller note stay on that card (`Cache-Control: private, no-store`); public author and work responses do not carry them. `GET /api/me/orders` is summaries only. `PUT /api/me/contacts` requires a session younger than five minutes and queues `CONTACTS_CHANGED` with `eventId` only. Buyer and seller transitions, `POST /api/orders/:publicId/offer-next`, admin outcome and void-strike, and `POST /api/admin/users/:id/ban` use conditional writes. `commitOutcome` owns fail and complete; `failFixedPriceReservation` calls it and restores a fixed listing. `offerNext` reuses `createOrder` for at most two `SECOND_CHANCE` offers. Two active buyer strikes block bid, purchase, and accept. The buyer's own refusal counts at once; a seller mark counts after 72 hours and not while that buyer's report on the order is open. `GET /api/admin/users/:id` adds `trustSignals` and no contacts. **Partial:** those facts are not on the author order card or the admin order and report views yet (COMMERCE §7). `orders.failed_by` is migration `20261030190000_order_failed_by`. User status stays `active|banned`. `SellerProfile` `SUSPENDED` stays a separate author status (DEC-152). Nothing closes an `ACTIVE` order on its own. **NEEDS-DECISION:** admin `FAILED` → `COMPLETED` is refused (`PRODUCT_IN_SALE`) while the work has a `SCHEDULED` or `LIVE` listing, which is stricter than COMMERCE §6.1. Founder to confirm. Tests: `commerce-orders.integration.spec.ts`, `trust-signals.spec.ts`, `antifraud.policy.spec.ts`.

## 2026-10-30 — Fixed-price purchase

**Implemented** locally. `POST /api/listings/:id/purchase` is on `CommerceModule` (`OrdersService.purchase`, session and verified email, `Cache-Control: no-store`, no purchase rate limit). `createOrder` is the only order insert: public id, deal code, snapshots, deadlines, and the buyer/seller letters. The purchase transaction locks the product, then the buyer, then reads `dbNow(tx)`. The same idempotency key and normalized comment returns that order; a different comment is `IDEMPOTENCY_KEY_REUSED`, and another key after the sale is `LISTING_NOT_OPEN`. The listing becomes `ENDED` and the public mark is `RESERVED`. Author cancel after purchase sees the listing already `ENDED` and returns 409 without writing. `failFixedPriceReservation` marks the order `FAILED` and `restoreFixedPriceListing` returns a fixed-price listing to `LIVE` in the same transaction. Order card, fail, and complete HTTP are the orders entry above. Tests: `commerce-purchase.integration.spec.ts`.

## 2026-10-30 — Bids

**Implemented** locally. `POST /api/listings/:id/bids` and `GET /api/listings/:id/bids` are on `CommerceModule` (`apps/api/src/commerce/bids.service.ts`). Placement is one Read Committed transaction: product row lock, then `AntifraudService.lockUsers`, then `dbNow(tx)`. The same idempotency key and amount returns the stored bid, including a voided bid; a different amount is `IDEMPOTENCY_KEY_REUSED`, checked before insert. The amount must be a multiple of the currency's smallest step. A bid at or after `endsAt` is `LISTING_NOT_OPEN` using that database time. Soft close uses `resolveSoftCloseEndsAt`. The previous leader gets one `OUTBID` row with `bidId` unless `outbidEmail` is off. History is the latest 20 non-voided bids as `Участник N`, numbered from every bid, without names or contacts. `@RateLimit` is 10 requests per minute per user per listing. `assertCanAct` also requires a deal contact, fewer than 2 active buyer strikes, and fewer than 3 reservations (`ACTIVE` orders plus lots the user leads). The public lot `viewer.blockedReason` does not include those three. Ban voiding runs in the same ReadCommitted transaction as the ban, under product then user row locks. An exhausted retry is `conflict`. Fixed-price purchase is the entry above. Order card, fail, and complete HTTP are the orders entry above. A second author account without the shared-browser signal can still bid. Tests: `commerce-bids.integration.spec.ts`, `antifraud.policy.spec.ts`.

## 2026-10-30 — Listings

**Partial.** `CommerceModule` is on the API boot graph. `POST /api/works/:productId/listings` and `POST /api/listings/:id/cancel` use `SessionAuthGuard` and `VerifiedEmailGuard`. `POST /api/admin/listings/:id/remove` requires an admin and writes `audit_events` in the same transaction. `GET /api/works/:publicId/lot` is `Cache-Control: no-store`, returns `viewer: null` when nobody is signed in, and does not lock the viewer row. `assertBuyerEligible` still locks that user. `dbNow(tx)` in `apps/api/src/core/time/db-now.ts` reads `clock_timestamp()` after the product lock. Author cancel is `updateMany` with `authorCancelWhere`. A product is in sale when a `SCHEDULED` or `LIVE` listing exists or an `OFFERED` or `ACTIVE` order exists. The public work response does not include the listing. The worker caches `/api/works` and `/api/authors` for 30s and does not cache `/api/works/:id/lot`. Fixed-price purchase is the entry above. Bid placement and the later `assertCanAct` checks are in the bids entry. Tests: `db-now.spec.ts`, `listings.service.spec.ts`, `listing-state.spec.ts`, `product-write-guard.spec.ts`, `commerce-listings.integration.spec.ts`, `deploy/cloudflare/src/router.spec.ts`.

## 2026-10-30 — Notification outbox and settings

**Implemented** locally. `enqueueNotification` writes `notification_outbox` in the caller transaction (`INSERT ... ON CONFLICT (id) DO NOTHING`) and does not send. A repeated payload is a no-op; `CONFIRM_DEAL_REMINDER` requires `slot` `24h`|`48h`, `OUTBID` requires `bidId`, `ORDER_REPORTED` requires `reportId`, and `CONTACTS_CHANGED` requires `eventId`. `OUTBID` follows `user_notification_settings.outbid_email` (default on); every other kind is always queued. `TickService` job `notifications.send` claims up to 20 due rows for verified addresses (`FOR UPDATE SKIP LOCKED`), increments `attempt_count` at claim, and sends through `MailTransport` with a 10 second bound. Delivery is at-least-once: a timeout or crash after SMTP accept can send the letter again. Unknown SMTP failures back off until 10 attempts, then `FAILED`; a definite SMTP reject is `FAILED` immediately. A due row already at 10 attempts is `FAILED` without another send. The error log has the outbox id and kind, not the address. Templates avoid «выигр» / «приз» / «розыгрыш», link `/account/orders/{publicId}`, and omit the other party's contacts. `GET/PUT /api/me/notification-settings`, admin-only `POST /api/admin/notifications/retry-failed` (`FAILED` created within 48 hours, `attempt_count = 0`, audit `NOTIFICATION_RETRY` only when a row changes), and `GET /api/admin/health` (`lastTickAt`, `TICK_CRON` as `cronConfigured`, live auctions, failed mail, open reports). Tests: `notification-outbox.spec.ts`, `notifications.integration.spec.ts`. Listing HTTP is in the listings entry above. Orders are still Not implemented. Bid placement is in the bids entry. There is no `failed_at`, so the 48-hour retry window uses `created_at`. There is no public site-origin env; the link origin stays `PASSWORD_RESET_URL_BASE` or the CORS origin.

## 2026-10-30 — Commerce pricing and state rules

**Partial.** `packages/contracts/src/commerce.ts` owns `bidStepMinor`. `apps/api/src/commerce/auction-pricing.ts` re-exports it and owns `minimumBidMinor` and soft close (`resolveSoftCloseEndsAt`: inside the window the next end is `now + extension`, capped at `originalEndsAt + max`, and never earlier than the current `endsAt`). `listing-state.ts` owns `effectiveListingState` and `canAuthorCancel`. `order-state.ts` owns `assertOrderTransition` (`ORDER_TRANSITION_NOT_ALLOWED`) and `faultOf`. Listing HTTP and `dbNow` are in the listings entry above. `Clock.now()` is not deal time.

## 2026-10-30 — Commerce V2 schema and contracts

**Partial.** Migration `20261030130000_commerce_v2` recreates sales tables in integer minor units (`BYN`|`RUB`) and adds deal contacts, reports, notification settings/outbox and favorites. Step tables and sale request/response schemas are in `packages/contracts/src/commerce.ts`; contact and notification schemas are in `packages/contracts/src/user.ts`. No sale HTTP yet. `users.phone` stays. `phone_verification_codes` is removed; that model had no readers.

## 2026-10-30 — Antifraud lock order and UTC signal time

**Implemented locally / live Needs verification.** `FraudSignalsService.lockUsers`
locks the named user ids with `ORDER BY id` before any user mutation or audit
insert. `releaseHold`, `updateUserStatus` / `banUser`, and
`AdminUserService.revokeSessions` (through `AntifraudService.lockUsers`) all take
that lock on the admin and the target. `recordSignal` writes
`(clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3)` and keeps `users.updated_at`
with `GREATEST`. `antifraud-signals.integration.spec.ts` covers concurrent
session revoke against ban and against hold release when the admin id sorts
first, an `updated_at` already an hour ahead, and a session `TimeZone` of
`America/Los_Angeles`. Ban owner, guards, routes, and Turnstile action
`email_login` in `13-APPLICATION-SECURITY.md` match the code.
`RATE_LIMIT_MAX_BUCKETS` and `RATE_LIMIT_CLEANUP_INTERVAL_MS` are removed from
`.env.example`; application code does not read them.

**Implemented 2026-10-31 (`DEC-152`, founder confirmed):** account ban is `User.status = banned`;
`SellerProfile` `SUSPENDED` stays a separate author status. New bids, purchases, and orders
on that seller's listings are refused. The close tick ends the listing `ENDED` with no order
([W3 audit](../launch/waves/W3-commerce-backend.md#аудит-плана-2026-10-30)).

Local this session: API unit 688 passed with `BIDPLACE_ENV_FILE` unset.
PostgreSQL integrations passed one file at a time: signals 23, admin emergency
4, rate limit 5, auth transport 24. Together those four files exceed the
existing 10s `beforeAll` limit while waiting on the shared migrate lock; the
limit was not raised. API typecheck and lint passed. Docs link check passed.
Live Cloudflare, SMTP, R2/CDN, and Cron remain Needs verification.

## 2026-10-30 — W2b signal clock and serializable holds

**Implemented locally / live Needs verification.** `FraudSignalsService.recordSignal`
touches `users.updated_at` after the user lock and inserts `fraud_signals.created_at`
from post-lock `clock_timestamp()` (`apps/api/src/antifraud/signals/fraud-signals.service.ts`).
That same timestamp is the inclusive 24-hour lower bound. A stale Serializable
`assertCanAct` then conflicts on `SELECT … FOR UPDATE`, and
`runSerializableTransaction` retries to `BUYER_BLOCKED`.
`antifraud-signals.integration.spec.ts` covers that wait and a signal that
expires while the caller transaction is open. Repeatable Read remains
unsupported. This session: that file passed 18 tests three times; API typecheck
and lint passed. Live Cloudflare, SMTP, R2/CDN, and Cron remain Needs verification.

## 2026-10-29 — W2b antifraud module

**Implemented locally / live Needs verification.** `AntifraudService`
(`apps/api/src/antifraud/`) owns auth abuse, durable `rate_limit_counters`,
invisible Turnstile proof, `fraud_signals`, `purchase_holds`, and canonical
ban/unban. Migration `20261029210000_fraud_signals`. Two distinct signal kinds
in 24 database hours create one hold (`BUYER_BLOCKED`); one kind does not.
Caller transactions are Read Committed, or Serializable with whole-transaction
retry. Signal time is taken after the lock via clock_timestamp. Each
recordSignal touches the user row so stale Serializable snapshots conflict and
retry. Repeatable Read is still unsupported. `POST /api/admin/users/:id/release-hold`
releases a hold. Ban keeps user status `banned`, increments `sessionVersion`
in the transaction, and delivers media revocation after commit. Strikes, the
3-booking cap, bid voiding, and purchase runtime remain W3.
`RATE_LIMIT_MAX_BUCKETS` and `RATE_LIMIT_CLEANUP_INTERVAL_MS` are not read.

Local this session: API unit 686 passed and 2 env-path tests passed in a
separate mocked run (688 total); PostgreSQL integrations 173 passed and 1
browser-smoke opt-in skipped across auth transport, social auth, password
reset, rate limit, signals, admin emergency, and media lifecycle, plus 28
auth-abuse tests; contracts 50 passed. API and mobile typecheck/lint passed.
Direct builds passed for contracts, database, api-client, API, design tokens,
and the mobile web export. Docs link check passed (105 files). Registration
browser at 390 was Chromium and WebKit 1+1 in Task 3 and was not repeated.
Live Cloudflare Invisible mode, SMTP, R2/CDN, and Cron remain Needs verification.

## 2026-10-29 — PR73 review fixes

**Implemented locally / live Needs verification.** Media recovery reports exhausted
FAILED REVOKE/CLEANUP without retrying them or advancing `system_heartbeats`.
`product-publication.ts` rejects nonrestore approval and archive during a sale;
moderation checks before media enqueue. Product lock contention returns
`PRODUCT_STATE_CONFLICT` (409) after a bounded wait. Exact completed hidden
approval retries preserve audit and PUBLIC bytes. Profile restore now shares the
pre-PUT compensation journal, preserving PRIVATE and unrelated public references;
owner/admin image reads skip catalog queries and use private cache policy.
Worker scheduled failures reject with a fixed safe message; release hold skips
forwarding. Local checks: API unit 668 + 2 isolated mocked config-path tests,
97 PostgreSQL integration cases, API typecheck/lint/build, Cloudflare
43 Worker + 25 script tests and typecheck/lint. Draft CI does not cover these
full local gates. No push, Ready transition, remote Verify, merge or deploy.
Provider fencing, live R2/CDN/Cron acceptance and strict privacy atomicity remain
open; the 30s heartbeat keeps the database active while its Container is awake.

## 2026-10-29 — Failed Work restore compensation

**Implemented locally / live Needs verification.** `media-lifecycle.service.ts`
commits generation-bound PUBLIC REVOKE intent before restore delivery, checks the
current source lease, and rearms cleanup for manual retries. Only its exact FAILED
restore on ARCHIVED Work bypasses PUBLIC deletion blocking. PRIVATE originals,
RUNNING leases and legitimate shared public references remain protected.
`media-lifecycle.integration.spec.ts` covers partial two-image delivery, interrupted
failure transition/fresh-service recovery, journal persistence outage, shared
references, same-generation retry and later restore cycles. API media/publication
integration, media unit, typecheck, lint and build checks pass locally.
Compensation does not prevent brief exposure before cleanup/purge. Pre-existing
FAILED restores without a journal require manual retry; live R2/CDN remains open.

## 2026-10-29 — Hidden Work media privacy (Opus P1)

**Implemented locally / live Needs verification.** `core/media/media-lifecycle.service.ts`
keeps ARCHIVED nonrestore revision approval in PRIVATE, advances the publication
pointer/audit, and leaves unwritten PUBLIC manifests unready. Each Product PUBLIC
write shares the hide row lock and rechecks operation lease/generation/status;
PRIVATE reads remain outside the lock. `media-object-store.ts` propagates a 60s
publication abort deadline through reads/body consumption/writes before the 65s
transaction timeout. Hide may wait or fail under slow delivery; it cannot succeed
then be followed by that approval's PUBLIC writes. Explicit restore still delivers
from PRIVATE; profiles, shared-public-reference revoke guards and schema are unchanged.
Regression evidence: `media-lifecycle.integration.spec.ts` checks zero hidden PUTs,
known former URL absence, both deterministic delivery/hide orderings, and restore;
`media-object-store.spec.ts` checks abort-before-write and body cancellation.
Live R2/CDN acceptance remains Needs verification.

## 2026-10-29 — W1 publication state owner

**Implemented locally / live and visual Needs verification.**
`products/product-publication.ts` is the only Product status/published-pointer
writer; author/admin/media use locked conditional transitions. Hidden revision
approval retains ARCHIVED with the new pointer, with media on/off; deterministic
hide/approval, PENDING/FAILED cleanup and manual-retry regressions preserve public
revocation and private sources. `product-write-guard.ts` owns sale checks;
`portfolioCatalogProductWhere` owns catalog/direct/image eligibility. Seller
suspension uses the actual `AdminModerationService` boundary; its state machine
is unchanged. Contracts expose PRODUCT_STATE_CONFLICT/PRODUCT_IN_SALE (409), and
mobile `apiErrorMessage` maps the two approved reasons in hide/save consumers,
including inside cabinet/profile dialogs. API test files now participate in
ordinary typecheck/lint. Local commits, checks, rulings and limits:
[W1 journal](../launch/waves/W1-publication-owner.md#журнал-исполнения-2026-10-29).
No schema/dependency/product-decision change, merge, push or deployment. Longer
copy wrapping/focus/zoom/device screenshots, dedicated auth-abuse/browser opt-ins
and live storage acceptance remain Needs verification. Later waves are not started.

## 2026-10-29 — W2 scheduler tick

**Implemented locally / live Needs verification.** Worker scheduled forwarding
and public internal-route 404, Nest `core/tick` registration/30-second timer,
single-flight/cooperative 20-second budget, private guard and persisted heartbeat
are implemented. Migration `20261029010000_system_heartbeats` adds
`system_heartbeats(name, at)` and must precede this runtime. Enabled media uses
one bounded recovery batch for due revoke/cleanup and expired RUNNING PUBLISH;
manual PENDING/FAILED publication retries and existing leases/CAS remain.
Persisted media failures prevent heartbeat success; old timers only accelerate.
Empty `TICK_CRON` keeps Cron disabled and clears a prior schedule on final deploy;
production-only deployment requires `main`. W3 commerce, admin health and outbox
remain **Not implemented**. Local final checks and commit evidence:
[W2 journal](../launch/waves/W2-scheduler.md#журнал-исполнения-2026-10-29).
No live migration, deployment, provider/CDN or Cron acceptance is claimed.

## 2026-10-29 — Launch documents integration, stage B

**Partial.** Stage A is merged through PR #71 at `95083515`; this supersedes
the pending-main note below. `fix/launch-docs-integration` combines that main
with the unchanged source `fix/launch-docs-review` (`54925364`). Both decision
entries are retained verbatim: commerce `DEC-150` and photo `DEC-151`; the
architecture keeps W0 facts and the planned logic-owner table. Launch README
records the actual W0 state; W1's prompt includes its existing Task 0.
No runtime, API, schema, workflows or product decisions change. Documentation
acceptance uses byte comparisons, `pnpm docs:link-check` and `git diff --check`;
the integration PR records their results and merge. Photo acceptance stays
Partial (`DEC-112`, story CDN, native); W1 and production deploy are not started.

## 2026-10-29 — W0 integration into main, stage A

**Needs verification.** Integration branch `fix/w0-main-integration` starts from
`feature/photo-workflow` at `8f49d646` (merged PR70) and merges `main` at
`5a052ad1` with both histories retained. The sole add/add production workflow
conflict keeps the current W0 file: manual-only deploy, main guard, main Workers
CI branch and existing release/security gates. Production runtime files are unchanged from
W0. PR71 CI exposed the previously recorded async reconciliation test race;
the test now waits through its existing owner helper before unchanged assertions. Local ops32/32, docs links99 and diff checks pass; PR CI and actual main
integration are tracked by the integration PR. No production deploy occurs.
Stage B is reserved for separate integration of `fix/launch-docs-review`
(`54925364`); W0 Complete and W1 readiness are not claimed before that work.

## 2026-10-29 — Partial staging keeps its original story revision

**Partial.** Follow-up review reproduced a remaining `ImagesService` /
`MediaLifecycleService.stage` boundary: after a private object write failed in
R1, replay of its operation key in R2 returned201 and created a hold there.
The upload operation now records its revision in the creation transaction before
object writes. Retry retains that binding, and a conditional update supports
existing unbound operations. The HTTP regression requires409 in R2, no hold in
R2, and successful recovery in R1. No migration, UI or limits changed.
API unit478/478, integration61/61, API typecheck/lint and dependency build pass.
Verification results are recorded in the [W0 journal](../launch/waves/W0-photo-and-trunk.md).

## 2026-10-29 — Story revision binding and rejected encodings

**Partial.** `8a6e3620` requires `X-Photo-Revision` on story upload. The client
stores the editing revision when the photo is selected and sends it again on
replay. The API checks that revision before staging and after the Product lock.
A replay for a different revision returns 409 and does not create a hold. A
lost response on the same revision still returns the existing hold, and the
five-photo limit stays. The revision is not part of the idempotency hash.

`080bc7c6` covers one `mediaAssetId` held by two revisions. Saving the first
releases only its hold. After cleanup, the second reference, `READY`, and the
stored bytes remain. Production cleanup was not changed: the defect did not
reproduce. `ec860de9` deletes a rejected encoding through `deleteGeneratedImage`
when the result is too large or cannot be read; the source file and an accepted
URI stay. `b4af2da2` types that spy. Verify on `9252cee8` rejected the unused
parameter; `8b578f2d` uses the spy argument.

Addressed checks: API image unit 34/34, api-client images 4/4, mobile
prepare/editor/submit 131/131, integration `work-media-http` and
`author-story-catalog` 18/18. Four-package typecheck, API/mobile lint, API
build, and web export pass. Chromium/WebKit story matrix 12/12. Commands and
the unchanged Partial scope are in the
[W0 journal](../launch/waves/W0-photo-and-trunk.md). `DEC-112`, story CDN, and
native acceptance stay open.

## 2026-10-29 — W0 acceptance and main workflow preparation

**Partial.** Supersedes the previous W0 gate refusal: founder explicitly approved
metadata-only save-race fixture corrections, current browser flow/locators and
main-only push checks. `d701f87a` keeps the same save/lease/concurrency assertions
and uses revision-owned gallery positions; backing image identity and exact
locked409 are checked. Browser flows explicitly upload photos and retain
draft/revision recovery and no-extra-write assertions. Shared contract lint is
clean. `8f610267` prepares Verify/production workflow and Workers CI branch for
main; ops32/32 pass. No switch/reset/push/merge/deploy was performed. Actual
cutover remains a founder action (W0 Task5).

Review of `9a2bdf97..8f610267` required one fix. A pending first upload was not
dirty, so transition owners skipped save, and keyed replay called public
`addImage`, which the save's own transition lock blocked. `8a5de85a` marks that
pending intent dirty at staging; public `addImage` still checks the user lock,
and save calls the internal upload. Identity, owner and session guards stay.
Photo limits are `DEC-151`. Published `DEC-150` on `fix/launch-docs-review`
(`54925364`) is the deals decision.

Mobile1138/1138, API476/476, integration59/59, contracts48/48, api-client51/51,
Chromium/WebKit12/12 and ops32/32 pass. Four-package typecheck, API/mobile/shared
lint and API/web builds pass. [W0 journal](../launch/waves/W0-photo-and-trunk.md)
owns commands and results. Overall photos remain Partial: shared-byte reuse
(`DEC-112`), story CDN and native acceptance are outside W0. Merge
`fix/launch-docs-review` after this W0 review and before W1.

## 2026-10-28 — W0 photo/story hardening (`DEC-151`)

**Partial.** Tasks1–4 changes: `replaceProductStory` atomically releases unused
story-purpose revision holds; `ImagesService.addStoryImage` checks admission
before staging and under lock; `SharpImageProcessor` shares gallery/story pixel
budgets. Contracts own 10MiB story input and ten gallery photos; 20MiB story
aggregate budget removed. Media retries stop at20 without resetting timestamps.
Client uploads use `WORK_PHOTO_PREPARE`; upload preserves story text/focus, blank
alt becomes null at serialization while typing keeps spaces; server owns hold release.
A save reconciles an uncertain upload by its existing key before PUT; failure
preserves text and never releases an unseen hold. `story-local-draft.ts` owns v2;
editor uses StyleSheet/tokens, old optional gallery branch removed.

API unit476/476, addressed frontend119/119, four-package typecheck and web export
pass. Integration57/59 (two gallery atomicity failures also on base). Story UI
Chromium/WebKit4/4 pass, before/after390×874 stable (one frame has46 toolbar-edge pixels differing by1 RGB level).
Mandatory browser gates6/12 pass; protected old selectors fail. Full mobile gate
1127/1131 passes; four synthetic picker fixtures lack image metadata. The founder
explicitly declined fixture changes; the protected gate remains unclosed. Assertions
and timeouts remain intact. Independent review stopped at its usage limit; two
concrete findings were reproduced and fixed (upload replay before save, alt typing). Shared lint finds two
pre-existing duplicate enum imports in contracts/admin.ts. Full evidence and
rulings: [W0 journal](../launch/waves/W0-photo-and-trunk.md#журнал-исполнения-2026-10-28).
Task5 (main/CI/deploy) explicitly deferred. `DEC-112` reuse, story CDN and native
acceptance remain open; no overall Implemented claim.

## 2026-10-28 — Launch plan and docs restructure

- Not implemented: commerce (`DEC-149`): listings, bids, orders, reports, strikes,
  notifications outbox, favorites, scheduler tick, share export. Plan:
  [`docs/launch/`](../launch/README.md) waves W0–W7; rules: [COMMERCE](../launch/COMMERCE.md).
  Runtime stays portfolio-only; old commerce stays off (`DEC-084`).
- Docs: old plans, dated audits, `docs/tasks/`, `docs/archive/` and
  `16-PORTFOLIO-ACTIVE-BACKLOG` deleted (recover: `git show 036d2cc4:<path>`);
  `15-POST-MVP-BACKLOG` is post-launch only; `16-COMPONENT-OWNERS` →
  `17-COMPONENT-OWNERS`. `pnpm docs:link-check` passes.

## 2026-10-28 — Story interaction and opening avatar acceptance

**Partial.** Supersedes the control-gutter claims below: the selected story block
is raised so the whole 44×44 trigger receives hits; the neighboring textarea
stays outside that gutter. `product-draft-story.tsx` separates focus from height
measurement and recalculates height only on text/width changes. This prevents
scroll resets caused by transient zero height and handles 390→1024→1440→390
without reloading. `FormPageShell` uses Web keyboard dismissal `none`: RN Web's
`on-drag` blurs on programmatic scroll as well, losing focus while revealing a
field. Native keeps `on-drag`. The inactive gutter still has `pointerEvents="none"`.
`HomeOpening` now uses the existing plain avatar fallback and gray theme surface,
without manual retry controls; automatic retries remain. Plain fallbacks retain
an accessible image description through `ResilientRemoteImage`.

Chromium/WebKit checks cover all nine trigger hit points, independent neighboring
textareas, real wheel scrolling in a short viewport, subsequent keyboard input,
responsive textarea height, and pending/failed avatar requests. Existing photo/
story regression checks remain in scope. Upload/save/DnD and server contracts are
unchanged. [Evidence and actual checks](../audits/evidence/2026-10-28-story-interaction-final/README.md).
Native devices and actual browser zoom 200% remain **Needs verification**; wide
Figma parity stays **NEEDS-FIGMA**. Server gallery/story file reuse remains
**Not implemented**; session SHA-256 does not implement it.

## 2026-10-28 — Story editor control gutter

**Partial.** Story text is a row: the field and a 44px strip outside the
textarea (`product-draft-story.tsx`). Text width is unchanged. The active ⋮
stays in its own strip. A press on the neighbor's right edge or in that
neighbor's strip focuses the neighbor and does not open the other menu.
Inactive strips do not capture the press. Chromium and WebKit covered both
orders for two single-line paragraphs and for heading plus paragraph. WebKit
scrolls from the inactive strip; Chromium has no scrollport on this step.
Native gutter taps remain **Needs verification**. No upload, save, DnD, or
server file-reuse change.
[Evidence](../audits/evidence/2026-10-28-story-editor-controls/README.md).

## 2026-10-28 — Story editor active block controls

**Partial.** User decision, variant A: keep Figma text density (line-height
24/20, 6px gap) and show ⋮ only on the selected block. Hiding ⋮ on inactive
blocks differs from Figma and is accepted. `FigmaIconButton` `frame` is a real
44×44 hit box with the existing glyph centered; story ⋮ and menu delete use it.
Chromium and WebKit measured both at 44×44. Menu stroke is 144.5×51.5,
rx=ry=25.75. Toolbar stays 272.21875×53 against Figma 275×52.
The text field keeps its right gutter. Selection is the block press or Web
focus, and choosing another block closes the previous menu. Native 44×44 is
**Needs verification** on a device (adjacent single-line ⋮, typing beside the
control, scrolling across it, Android parent clip). No upload, save, DnD, or
server file-reuse change. Session SHA-256 is not server reuse.
[Evidence](../audits/evidence/2026-10-28-story-editor-controls/README.md).

## 2026-10-28 — Story editor hit targets

**Partial.** `storyTextMenuFrame` keeps a text ⋮ at least 24px and inside the
gap before the next block. Native `hitSlop` reaches 44px horizontally and half
the free gap vertically; it is not 0. Web still ignores hit slop, so the
measured box is 24×24. Delete stays `FigmaIconButton` compact (Web 34×34,
Native slop to 44). The gap from 44px needs user agreement. The menu ring uses
`figmaButtonStrokeRadius` (measured rx=ry=20.75). Vitest loads
`react-native-svg` through the existing setup stub. Playwright Chromium and
WebKit passed both story scenarios on ports 3011/8091 without `prepare.mjs`.
Toolbar allowance versus 275×52 is −2.78125 by +1.
[Evidence](../audits/evidence/2026-10-28-story-editor-controls/README.md).
Browser zoom 200% and Native iOS/Android were not run. No upload, save, DnD,
or server file-reuse change. Session SHA-256 is not server reuse.

## 2026-10-28 — Story toolbar shared primitives

**Partial.** `figmaButtonSizes` includes `compactIcon` (`figma-button.ts`,
`FigmaButton`). `FigmaIcon` registers `image-02` beside `image-01`.
`typography.subtitle` is 14/20/400/0; `bodySmall` tracking stays −0.14.
`destructiveInk` is `#731A06`; `destructiveFill` is unchanged. Toolbar/menu
surface role remains `surfaceMuted`. Story glyphs use `stroke.icon` (1.3).
`product-draft-story`, `product-block-actions`, `FormPageShell.contentGap`
apply the story geometry (12/6/20 gaps, 52px toolbar, menu styling); `theme.spec`
and `work-media-lifecycle.spec` extended. Typecheck, lint, unit, e2e-fence,
web build pass; Playwright and Native not run (Needs verification). No API change.

## 2026-10-27 — First story input identity and upload status

**Partial.** `product-draft-story` renders the virtual empty paragraph and first
real block through the same keyed subtree; `useProductStoryEditor.addText`
adopts that key. Initial typing preserves the field instance/focus/caret;
blank content still filters out at save. Removed the duplicate empty-story hint.
The existing fixed-height status area now says «Загрузка фотографий» while a card
is sending, with distinct preparation/order/completed states. No DnD changes.
**Not implemented:** automatic server reuse of an identical file selected in
gallery and story. Session SHA-256 only detects repeated gallery selection;
it does not implement shared server media reuse. [Evidence and checks](../audits/evidence/2026-10-27-story-input-status/README.md).

## 2026-10-27 — Photo status and story interaction follow-up

**Partial.** User-selected UI/client scope: `product-draft-images` keeps stable
status geometry and local previews until server decode; session SHA-256 avoids
rereading prior selected files (`expo-crypto`). Duplicate text is explicit.
`ProductBlockActions` keeps a compact menu/focus attached to a block during
movement. `product-draft-story` has a virtual empty text field, direct picker,
growing inputs and no redundant gallery/back controls; blank text is omitted by
`useProductStoryEditor` without changing meaningful block keys. Server media reuse
is deferred, explicit gallery upload retained. No backend/schema/API change.
[Implementation, checks and evidence](../audits/evidence/2026-10-27-photo-story-followup/README.md).
Manual user drag, rounded OS ghost, physical Native and live CDN remain unverified.

## 2026-10-27 — Connected Chrome photo acceptance

**Partial.** Existing test API/Expo Web and an isolated author fixture allowed
three-photo upload and manual photo-editor checks through creation step2 and
ordinary draft editing. Actual browser zoom200% at600×349 CSS viewport: Done is
accessible, tools reachable by scrolling, Done returns to the form. Original CTA
loss remains **not reproduced**, cause unknown. Manual mouse attempts did not
confirm reorder/rounded ghost; physical Native, JS-load smoothness and live CDN
remain unverified. Runtime `ee4b71fd` unchanged; no full test/build rerun.
[Addressed acceptance and screenshots](../audits/evidence/2026-10-27-photo-manual/README.md).

## 2026-10-27 — Manual photo acceptance availability

**Partial.** Runtime `ee4b71fd` is unchanged. This pass checked environment only:
local browser connector disabled; CUA Testing window shows `chrome://intro/`;
checked Web ports8081/8087 are not listening. `simctl` is unavailable and
`adb`/`emulator` are absent from PATH. Manual ghost, true zoom200%, both editor
entries and Native interaction/performance scenarios were not executed.
Original missing CTA remains **not reproduced**. Native `runOnJS(true)` smoothness
under load is a device-check risk, not a proven defect. Existing tests/builds were
not rerun or promoted to manual evidence. No implementation/infrastructure change.
Detailed acceptance record.

## 2026-10-27 — Drag boundary and Native integration

**Partial.** Follow-up above `c96d3f3f`: whole-grid `PhotoDropArea.web` handles
mouse drop on vacant cells/gaps/add tile using fixed parent-cell geometry; outside
release restores order. `SortablePhotoTile.web` no longer owns mouse drop.
Native gesture attaches only to `PhotoDragSurface`, excluding edit/delete/Retry;
`FormPageShell` now supplies bounded edge scrolling and actual scroll delta.
`PaddedGrid.activeItemId` raises the active row across neighboring rows. This
supersedes the earlier “no native edge scroll integration” limitation in code;
physical Native overlap/gesture/cancel acceptance is still **Needs verification**.

Local checks: 1114 unit tests, media14/14 and shared-consumer6/6 Chromium/WebKit,
affected typecheck/lint and e2e fence passed. Final held-mouse/touch/keyboard
rerun4/4 and Web export passed; Web/iOS/Android export also passed.
[Mouse recordings](../audits/evidence/2026-10-27-photo-drag-final/README.md).

Owner tests check button exclusion, scroll-adjusted row insertion, commit/cancel,
scroll edges and cleanup. Browser mouse checks use down/move/up rather than direct
drop dispatch. Recordings and final checks are in the
follow-up audit.
No route/API/media contract or Figma styling change. Native runtime unavailable
(`simctl` absent). System drag ghost and true browser zoom 200% remain unverified;
original CTA disappearance remains **not reproduced**, not declared fixed by the
scroll padding or CSS zoom test. No user window closed; no merge/deploy.

## 2026-10-27 — Photo interaction corrections

**Implemented for tested local Web corrections; overall workflow Partial.**
`PhotoCropSurface.web.tsx`, `photo-editor.tsx`, `SortablePhotoTile` and
`product-draft-images.tsx` correct Original hiding, eager avatar preview, stable
picker slot, insertion preview/cancel and one error banner. Shared
`FormPageShell` owns bottom-action clearance; semantic tokens/shared button own
stage/preview surfaces and creation-action shadow/weight. No route/API/DB/media
revision contract changed. `product-draft-image-actions.ts` owns early preflight
busy, cleanup on unmount and targeted preparing before uncertain-result lookup;
operation keys/bytes, successful-photo reuse and safe replacement remain covered.

[Evidence and limits](../audits/evidence/2026-10-27-photo-fixes/README.md),
implementation review.
Node 22: media 12/12 + focused final media 8/8 + shared-consumer 6/6
Chromium/WebKit passed; affected unit/typecheck/lint and export results are in the
audit. Final keyboard-remount focus 2/2 and full Web/Android/iOS export passed.
Initial extra onboarding check reproduced its missing editor-confirmation
step on baseline `49831921`; helper corrected. Admin's broad acknowledgement
selector conflicted with a transient notice; exact acknowledgement plus all
public-revision checks passed. No assertion or timeout relaxed.

Physical Native (including drag-button exclusion/edge scrolling), actual browser
chrome/OS zoom, exact wide design and live R2/CDN remain Needs verification;
local CSS zoom 2 and Chromium CDP touch are not physical-device acceptance.
`.cursor/` untouched. No merge/deploy.

## 2026-10-27 — Photo state review pack

**Implemented for local Web evidence; workflow remains Partial.** Existing
`work-media-lifecycle.spec.ts` now records selection/duplicates/empty source,
10-photo limit, editor original/crop/rotate/flip/reset/focus/processing failure,
upload/partial failure/retry, discard dialog, order failure/saving/success,
primary deletion, post-reload server gallery and avatar states.
[86 PNG, 34 state categories, HTML gallery and manifest](../audits/evidence/2026-10-27-photo-states/README.md).
Runtime `804fe830` unchanged. Node 22: partial/order scenarios 4/4 and final
editor/avatar/reload rerun 2/2 Chromium/WebKit passed; affected typecheck/lint
passed. Initial capture wrongly expected local recovery after a full page
navigation; corrected to assert server-only gallery per the existing contract.
Physical Native, 200% zoom, session/revision conflict variants and live CDN are
not established by these images. No merge/deploy.

## 2026-10-27 — Photo edit icon reference

**Implemented for tested local Web icon change; workflow remains Partial.** Photo grid edit controls now select
Hugeicons `Edit03Icon` through the shared `FigmaIcon` registry, matching the
founder-provided pencil without an underline. Existing `pencil-edit-01` consumers
in CreatorHeader/CreatorWorkCard retain their icon. Button geometry, labels and
callbacks are unchanged. Node 22: 53 targeted owner/icon tests and affected graph
typecheck/lint, Web export, Chromium/WebKit media checks (2/2), formatting,
docs links and diff check passed. Preparation/error screenshots refreshed and
visually checked; Native rendering was not checked.

## 2026-10-27 — Photo grid acceptance cleanup

**Implemented for tested local Web corrections; workflow remains Partial.**
Above `2569f20b`, removed the standalone grid discard action and restored
«Продолжить» on the disabled upload/error CTA, preserving its availability rules.
Close opens the existing discard confirmation for idle unfinished photos;
cancelling keeps local edits, confirmed successful cleanup closes the form.
Unknown upload responses prevent closing after refused discard; session operation
identity guards late completion. Existing active-upload close/recovery remains.
Node 22.20.0: 1105 mobile tests, 45 targeted lifecycle tests, affected graph
typecheck/lint, Web export, four targeted Chromium/WebKit media cases and two
final close-dialog cases passed. Checks and refreshed error evidence.
Backend/architecture unchanged; Native gestures, 200% zoom and live CDN remain
Needs verification. No merge/deploy.

## 2026-10-27 — Photo workflow review corrections

**Implemented for tested local Web/adapter corrections; workflow remains Partial.**
Follow-up to `43324a17` in
`feature/photo-workflow`: new source validation is independent from prior dedup
candidates; unreadable earlier sources are removed from comparison without
transferring their error. `product-draft-submit-lifecycle.spec.ts` covers
oversized/empty/unreadable → valid in a batch and separate picker selections,
while exact-byte duplicate/reselect coverage remains.
`PhotoEditor` renders preparation errors for both Work/avatar, retains draft
settings and supports retry/cancel. Native crop handles update bounded geometry
on gesture updates, with no pixel preparation until confirmation.
Web keeps four corner handles, circle-only avatar, exact Undo icon, plain
FigmaTabs rail and regular caption typography. Owner tests and actual rendered
browser processing-failure/retry checks added. 1104 mobile tests, affected graph
typecheck/lint and Web/iOS/Android export passed. Final sequential media suite:
8/8 Chromium/WebKit E2E passed without changing assertions/timeouts. E2E fence,
193-file docs link check, formatting and diff check passed.
Four-state screenshots and review.
No backend/API/persistence changes or broad hook refactoring. Native simulator
unavailable (`xcrun simctl` missing); physical gesture/output remains Needs
verification. No merge/deploy.

## 2026-10-26 — Photo workflow, DEC-148

**Partial.** Work selection/confirmation, per-card editor, exact-byte session
deduplication, addressed retry, composition lock, server-confirmed order and
in-process recovery implemented in `product-draft-image-actions.ts`,
`work-photo-session.ts`, `photo-editor.tsx`; avatar uses the same editor before
existing save. Revision crop/slot/version and replacement are owned by
`ImagesService`, contracts and migration `20261026160000_work_photo_slots`.
Cards consume crop; fullscreen retains full pixels. Immutable operation ledger,
owner-only SOURCE, transactional slot switch and cleanup/attach serialization
preserve revision/privacy boundaries. [Architecture](10-CODE-ARCHITECTURE.md).

Node 22.20.0: 1097 mobile unit tests, 470 API unit tests, 7 upload-safety integration
tests, 48 contracts / 51 api-client / 1 database unit tests, affected Turbo
typecheck/lint and API build passed. Web/iOS/Android export passed. Integration
includes crop-only without
stage, stable keyed replay, stale revision/order/delete, concurrent replacements,
staging rollback, controlled cleanup/attach and preserved published FULL. Six
Chromium/WebKit media E2E passed with original timeouts; 390/1024/1440 editor and
320–1440 error-layout evidence captured. E2E fence, docs links (193 files) and
diff check passed. Evidence and limits.
Native device gestures, HEIC, 200% zoom, full visual parity and live R2/CDN remain
Needs verification; wider exact parity is NEEDS-FIGMA.
No merge/deploy. Branch `feature/photo-workflow` starts at `9ef59acd` of
`feature/photo-preparation-core`; integration target remains
`origin/feature/portfolio-mvp-release` (implementation base `ef14bfe1`).
`23250a8b` is original plan context, not an integration base. Earlier preparation
entries below describe their historical cut; this entry supersedes their editor
and API absence statements. Founder Q1–Q5 are Confirmed in DEC-148.

## 2026-10-26 — Устранение повторного save перед photo upload

**Implemented (local checks passed).** `product-draft-save.ts.persistDirtyForm()`
ожидает активный save и проверяет актуальные dirty-поля React Hook Form;
`startUpload()` использует его вместо безусловной записи. `selectImages()`
сохраняет save → picker. При поздних правках владелец save сохраняет их перед
upload, при ошибке/смене владения останавливается. Unmount завершает владение
save operation/generation. Новая копия snapshot/dirty-state не создаётся.
`product-draft-save-race.spec.ts` проверяет реальные `products.update` и
`images.add` через существующую форму; lifecycle/retry owner остаётся прежним.
UI, editor, backend и зависимости не менялись.

Проверено на Node 22.20.0: 80 целевых owner-тестов; Turbo
`typecheck lint test build --filter=@bidplace/mobile...` (1083 mobile + 48
contracts + 51 api-client unit tests, Web/iOS/Android export); 6 media E2E
Chromium/WebKit (`playwright.media.config.ts`, порты 3101/8181), E2E fence,
`docs:link-check` (192 файла), `git diff --check`. Физические устройства и
live R2/CDN остаются Needs verification. Merge/deploy не выполнялись.

Целевая ветка интеграции: `feature/portfolio-mvp-release` (`origin/feature/portfolio-mvp-release`);
база `feature/photo-preparation-core` — `ef14bfe1`, первый коммит — `b978cf50`.
`23250a8b` (`fix/mobile-form-ux`) — контекст исходного плана, а не база этой
реализации. Посторонние изменения не переносились; история не переписывалась.

## 2026-10-26 — Техническая основа подготовки фотографий

**Implemented (local checks).** `product-draft-image-actions.ts` разделяет
`selectImages()` и `startUpload(selection)`; существующий `chooseImages()`
вызывает их сразу. Пачка фиксирует входы, сохраняет последовательность,
Blob/ключ при retry, частичный успех, approved-save и session/operation guards.
Unmount исключает поздний старт/применение результата. `readImageUpload` в
`prepare-image-upload.ts` переиспользует чтение/byte validation без обработки
пикселей; Work сохраняет 25 MiB, фото автора — прежние 1600px / 2 MiB и lifecycle.
Расширены `product-draft-submit-lifecycle.spec.ts` и `prepare-image-upload.spec.ts`;
`product-draft-save-race.spec.ts` сохраняет порядок save → picker.

Проверки на Node 22: Turbo `typecheck lint test build --filter=@bidplace/mobile...`
(1074 mobile + 48 contracts + 51 api-client unit tests; Web/iOS/Android export),
6 media E2E Chromium/WebKit (`playwright.media.config.ts`, порты 3101/8181),
E2E fence, docs links и diff check. API/schema/dependencies и внешний UI не менялись.
Пригодность библиотек и точка расширения — [architecture owner](10-CODE-ARCHITECTURE.md).
Подтверждение перед отправкой и редактор — **Not implemented**; native cropper,
HEIC на устройствах и live R2/CDN — **Needs verification**. Merge/deploy не выполнялись.

## 2026-10-25 — PR #67 final MVP integration

**Implemented for verified local web states; final-SHA CI tracked in PR #67.** Merged `068af087` (PR #66) normally
into Explore at `87a2ab68`. One conflict in this status owner retained both tasks.
`tokens.ts` retains Blur16/Native60 and icon1.3/heavy1.6/active2.5; deleted legacy
blur tokens remain absent. Overlay cards use the new CoverFrost; caption Works
remain without blur. Removed global `lastState` from `use-explore-state.ts` after
both browsers reproduced stale queries on independent Home → Search entry.
Owner unit/E2E regressions cover fresh entries and retained same-entry Back state.
Passed: 1053 mobile unit tests, graph typecheck/lint, 46 Chromium/WebKit E2E plus
six strengthened responsive checks, E2E fence, 192 docs links and diff check.
Web/iOS/Android export results and final-SHA CI are recorded in PR #67.
Native devices, exact desktop parity and blur background/resume remain unverified.

## 2026-10-25 — Dock Search simplification

**Implemented (local checks passed).** Founder
returned Search to the original 24px outline. Latest selection clarification:
inactive 1.3px, selected/pressed 2.5px; Add uses the same 2.5px while pressed
and 1.6px at rest (`DEC-147`, revises `DEC-146`). Removed masks, cutout/per-part rendering and previous 2.6/3.6px trials. The shared
`stroke.iconActive` is now 2.5px for selected Search and pressed Search/Add. Home/Profile retain
selected fill; routes/accessibility are unchanged. Owner dock E2E again compares
Search/Add strokes across selection, reload and Back/Forward. Six Chromium/WebKit
E2E, 1051 mobile unit tests, typecheck/lint, web build, docs links and diff checks
passed. Physical devices not checked.

## 2026-10-25 — Dock Search outline revision

**Implemented (local browser verification passed).** Founder revision: `FloatingDock` fills only
active Home/Profile. Search keeps its original 24px outline: selected/pressed 2.5px like pressed Add, inactive 1.3px; existing navigation state is preserved.
Source: working-copy Figma `7272:2707`, dock Search `7272:2790`. Owner E2E checks
compare Search/Add physical strokes through navigation, reload and Back/Forward.
Passed: six Chromium/WebKit dock E2E, 1051 mobile unit tests, typecheck/lint,
web build, docs links and diff checks. Physical devices not checked.

## 2026-10-25 — Filled active dock icons

**Implemented (local browser verification passed).** `FloatingDock` passes its
existing selected state to `FigmaIcon` for filled Home/Profile glyphs; Search
was subsequently revised to retain its outline (see entry above).
No route/API/auth/permission or navigation-state changes. Passed: 1051 mobile
unit tests, six Chromium/WebKit dock E2E, typecheck/lint and web build. Older dock
fixtures were checked against `8318f956`: direct login now hides the dock and
Home/footer have separate brand links; test routes/selectors were corrected
without weakening geometry, blur or focus assertions. Native devices not checked.

## 2026-10-25 — Explore acceptance refinements

**Implemented (local browser verification passed).** `FigmaTabs` moves one selection fill with
Reanimated and reduced motion; `FigmaIcon` owns constant physical 1.3/1.6px strokes
and the full Back arrow. Explore panes use the Figma empty-search state via
`SearchPaneStatus`/`PageState`; viewport content keeps the footer below the first
screen and active filters remain accessible. No API/schema/route changes.
Passed: 1051 mobile unit tests, 36 Chromium/WebKit E2E, typecheck/lint,
web/iOS/Android exports, 191 docs links and diff checks. Physical native
keyboard/Back/motion and exact desktop parity remain unverified.

## 2026-10-25 — Final cover glass

**Implemented for verified web states; native device acceptance Needs verification.**
`CoverFrost.web`, `cover-frost-style` and
shared blur tokens replace the 2026-10-24 blur60 experiment with approved
Dock-style Blur16/saturate115%/Mask35 for work/author bottoms, retaining the
independent scrim, content-driven panels and sharp controls. `AuthorCoverCard`
top stays a gradient. Unused image props/spec fields were removed. Relative to
PR #66 release base `bfab5198`, Native replaces the second `Image blurRadius=30`
with one original image in `BlurTargetView` and a lower `BlurView` intensity60.
The migration is part of this PR; the earlier comparison used intermediate
`66575248`. Its missing theme mock export was introduced and fixed within the
PR; the release-base theme test passes8/8.
Owner style/browser regressions updated;1049 mobile tests, contracts48/client51,
Chromium/WebKit E2E2/2,12 real catalog/viewport checks, lint/typecheck and
web/iOS/Android exports passed. Acceptance.
Review rerun:38 relevant unit tests passed; Verify/GitGuardian are green on
runtime SHA `85ac01e0` (not a result for later documentation commits).
No API, media pipeline, Dock or compact format changes; physical iOS/Android,
phone catalog smoothness and exact desktop Figma parity remain open.
2026-10-25 review follow-up: **Needs verification** for device load/replacement,
scroll/details return and background/resume (installed expo-blur 57.0.3;
upstream #51845/#51848). Device tooling is unavailable on this host. The
acceptance owner records the original
Blur-to-MVP then Explore synchronization procedure; normal merge `87a2ab68` now
executes it and preserves both token sets.
No dependency patch, Explore edit, merge or Native risk acceptance is recorded.
Verify/GitGuardian also passed on pre-follow-up documentation SHA `6633a3cd`.

## 2026-10-24 — Mobile moderation UI

**Partial (final verification pending).** `AdminModerationScreen` uses opt-in
summary cards; protected detail routes share gallery, vertical comparison,
history and captured-target decisions. Existing Users/catalog actions remain.
Admin dock separates `/admin`, `/analytics`, `/account`; ordinary dock unchanged.
Mobile source/UX review fixes and local checks are in the UI audit.
No role/migration/deploy. Hardware/exact desktop parity remain unverified.

## 2026-10-24 — Moderation filter contract clarification

**Implemented (local verification passed).** `adminQueueQuerySchema` now describes existing overlapping
filters: `APPROVED` selects the parent; review filters select editing revisions.
Extended seller/Work summary integration assertions cover approved parents with
pending edits. No selection logic, authorization, DTO fields or UI taxonomy changed.
17 owner HTTP/PostgreSQL tests, 47 contracts tests, contracts/API typecheck, API
lint/build with dependencies, docs links and diff checks passed. Independent
review has no substantial open findings; remote CI is recorded in PR #62.

## 2026-10-23 — Admin foundation

**Implemented (local verification passed).** Protected summary/detail/history API in
`AdminController`/`AdminModerationService`, revision submission cursor with unknown
time, separate snapshots, additive audit metadata and restore generations.
Seller restore, replay and media completion/deletion ownership corrected in the
existing lifecycle. Owner integration specs cover three restore cycles, outage,
lease takeover, UTC/history and private preview. Full `pnpm verify` passed;
follow-up API checks passed after the final inline-history correction.
No production migration/deploy.
Scope, compatibility and verification.

## 2026-10-24 — Analytics review corrections

**Partial (local verification passed; production prerequisites remain).** `publicAnalyticsPage` now follows canonical `/seller/[slug]`
and excludes its redirect alias. `WebAnalyticsCollector` preserves delivery without
Web Locks using one in-tab queue; simultaneous cold tabs can establish separate
browser identities. Extended owner units and navigation browser checks cover both
modes: 1036 mobile unit tests and eight Chromium/WebKit scenarios passed, as did
typecheck, lint, web build and docs links. Independent review has no substantial
open findings; remote CI is recorded in PR #63. No production enablement.

## 2026-10-23 — Analytics foundation

**Partial (local verification passed; production prerequisites remain).** Additive version 2 web ingestion in
AnalyticsService/AnalyticsProvider, signed browser proof, database dedupe/shared
inactivity sessions, three registration creation boundaries and protected
`/api/admin/analytics/foundation` with UTC/cohort/first-publication metrics.
Existing collection/dashboard remain legacy; new flags default off. Additive
migration only; no production enabling, policy publication or consent UI.
Full workspace verify, Cloudflare checks and Chromium/WebKit opt-in/off scenarios
passed; independent review has no remaining substantial findings.
[Definitions](analytics-metrics.md), scope/checks.

## 2026-10-23 — Оптимизация документации

**Implemented (docs only).** Сокращены `AGENTS.md`, карта чтения и product index;
текущие design/project/release сводки отделены от полных исторических журналов.
Убраны устаревшие execution-промпты с восстановлением из Git; DEC, security,
legal, raw research и evidence сохранены. Изменений API/UI/БД/deploy нет.
Измерения, список удалений и проверки — cleanup report.

## 2026-10-23 — Фото в объединённом MVP

**Partial (local verification passed).** SOURCE — приватный нормализованный
мастер до 5 МиБ (портрет до 2 МиБ); галерея принимает до 25 МиБ/8192 px/50M,
мастер до 4096 px; JPEG/PNG/WebP, EXIF-поворот, compact 16-bit PNG,
удаление metadata из публичных производных. Сохраняются partial success,
abort/timeout/idempotency и совместимость p1/p2.

До выпуска API обязательны миграции `20261022120000_normalized_media_source`
и `20261022180000_legacy_image_upload_identity`. Production migrations/deploy
не выполнены этим проходом. Результаты объединённого дерева: `pnpm verify`
(479 API unit, 1023 mobile, 159 integration, 28 прежних skips, web/iOS/Android
exports), 6 media E2E Chromium/WebKit и production web build прошли по записи
PR #59. CI точного merge SHA в этой документационной задаче не перепроверялся.

## 2026-10-23 — Portfolio design

**Browser-verified; native/live acceptance remains Partial.** `ProductDraftImagesStep`
использует адаптивные media tiles и bottomAction; автор — пять визуальных шагов
без изменения numeric URL/API стадий, с сохранением фото и сверкой после потерянного
ответа create. Общие CoverFrost, icon-button surface и creation chrome обновлены;
существующий footer проверен на нужных routes. Backend/API/media lifecycle не менялись.
Проверки, независимые ревью, Figma mapping и ограничения —
portfolio audit.

## История и обновление

- Полный журнал 20–23 октября.
- Журнал до 19 октября.

После изменения поведения обновить нужную строку и добавить одну короткую запись
со статусом, owner-модулями и фактически выполненными проверками. Детали приёмки
оставлять по ссылке в owner audit; не копировать его целиком сюда.


## 2026-10-23 — PR #58: auth + фото на актуальной MVP

**Partial (local verification passed; production gates remain).** База `7d0dc179`
объединена с auth `2e6fc2d1` в `feature/web-auth`. Сохранены SessionService,
EmailProofService/AuthAbuseService, normalized SOURCE/ImageProcessor, upload API
и новые auth/media migrations. Upgrade с MVP проверен с сохранением пользователя
и SOURCE; существующие security/media owners прошли полный `pnpm verify`; 32/32
Chromium/WebKit auth/media browser checks прошли. E2E API-транспорт получил
обязательные Origin/CSRF headers без изменения assertions/timeouts.
CI startup Expo воспроизвёл ошибку React Native из-за `NODE_ENV=test`:
только dev server получает development-окружение; workflow очищает группы
Expo/Vitest/Playwright при завершении и показывает Expo log при сбое.
Auth DEC-133–135 не перекрывают фото DEC-131/132. DEC-136 фиксирует синхронный
SMTP и открытый request timing; verify оценивается отдельно.

Проверки, измерения, причины выбора SMTP и оставшиеся gates.
Ready — только после полного зелёного CI итогового SHA; merge/deploy не выполняются.

## 2026-10-23 — PR #58: SMTP rejection/replay

**Partial (release gates remain).** `EmailProofService` воспроизводил ложный
успех replay после SMTP rejection и раздельную запись outcome/очистки кода.
Исправление связывает replay с ledger операции, атомарно снимает код/cooldown
только её активного ключа, сохраняет расход трёх flow attempts и общие квоты.
`AuthFlowService` читает согласованный email state; `OnboardingForm` обновляет
rejected state и меняет ключ без reload, сохраняя ключ при неопределённом сбое.
HTTP owner покрывает delayed SMTP, поздние outcomes, rollback и потерю commit
acknowledgement; client submit owner — три класса отказа. Результаты итогового
SHA и CI — [PR #58](https://github.com/yayauheny/bidplace/pull/58) и
отчёт.
DEC-136 и production gates сохраняются; merge/deploy не выполняются.


## 2026-10-23 — Сохранение незавершённого upload retry

**Implemented (client guard).** `useProductDraftImageActions` не открывает новый
picker, пока сохранена незавершённая пачка; `ProductDraftImagesStep` блокирует
Add до её завершения либо явной отмены остатка. Отмена не удаляет сохранённые
фотографии. Retry сохраняет Blob/ключ и не повторяет успешные файлы;
существующие lifecycle unit/media browser owners проверяют блокировку и повторное
разрешение выбора. Интро автора приглашает создать portfolio без обещания продаж.
Backend/API/media contract не изменены; детали проверок —
portfolio audit.


## 2026-10-23 — Завершение галереи перед продолжением

**Implemented (client flow guard).** `canOpenProductWizardStep` и
`useProductDraftNavigation` блокируют последующие шаги при незавершённой upload
очереди. Continue/step selector используют то же правило; после retry/cancel
переход разрешён. Lifecycle/media browser owners проверяют ошибку, retry и отмену;
серверный контракт и возможность сохранить частичный draft не менялись.

## 2026-10-24 — Mobile analytics UI

**Partial (local API/mobile/adaptive acceptance and builds passed; CI/hardware pending).**
`AdminAnalyticsScreen` replaces legacy overview consumption with the protected
foundation API: browsers/sessions/views/all registrations, proven 30-day cohort,
first-publication growth and current moderation. Existing read contract accepts
opt-in activity fields; no persistence/dependency changes. Server collection
permission and client build collector are distinct; unknown history/coverage and
immature/empty cohorts stay explicit. PostgreSQL19 owner tests, period11 and client49
pass. Mobile screenshots/review and final checks: audit.

Analytics UI accessibility follow-up: labelled period/metric panels and
keyboard/DOM associations use the existing public-screen pattern; no API change.

## 2026-10-24 — Analytics day selection review

**Partial (local browser/typecheck/lint passed; hardware/production remain open).**
`AdminAnalyticsGrowth` replaces up to 90 inline day tabs with one existing
`FigmaSelectField` and compact searchable `FilterSheet`. `FilterOptionRow` adds
opt-in radio navigation; the group preserves ordering, one Tab entry and focus
return. Independent source review found no remaining actionable issues.
No API, service, table, migration or dependency changes in this correction.
Checks and evidence: analytics audit.

Moderation UI accessibility follow-up: labelled detail tabpanel and queue selection
toolbars replace dangling references; web keyboard/DOM acceptance4/4 passes. Native
selected-state branches are covered by owner units; physical screen reader remains
Needs verification.

## 2026-10-24 — Moderation UI review follow-up

**Partial (checks in progress).** `AdminModerationDetail` returns through existing
navigation after a decision, preserving a mounted queue/search/filter/scroll
instead of querying an unrelated default next item. Existing PUBLISH
PENDING/RUNNING metadata blocks further revision decisions and exposes status
refresh; FAILED retry and parent restoration keep their existing server rules.
No API, persistence or permission changes. Owner19 tests and independent source
review passed; browser/CI results are recorded in PR #64.

## 2026-10-25 — Unified Explore

**Partial / Needs verification.** `apps/mobile/src/features/explore` owns one
canonical route, URL codec, navigation-entry drafts/scroll, inline Reanimated
header and three panes reusing `usePortfolioWorks`, `usePortfolioAuthors` and
`categoryKeys.all`. Works/Authors/Search aliases and Dock/Home/Desktop/footer
are migrated; old overlay/provider/surfaces and standalone catalogs removed.
No backend/API/auth/media changes. Owner regressions cover X/filter separation,
section drafts, reload/Back/Forward, pagination/retry and result-tree identity.
Verified:1047 mobile unit tests, typecheck/lint,70 Chromium/WebKit E2E +8 geometry checks, Web/iOS/Android exports, fence and docs links. PR44 reconciliation and remaining device/design gaps:
Explore report.

## 2026-11-02 — Web EXIF orientation

**Partial (local Chromium pipeline verified; server save/reload and other devices need verification).**
`PhotoCropSurface.web` leaves EXIF orientation to the shared browser decode instead
of applying it again through cropper transforms and Expo export. The isolated
`e2e/photo-harness` owner checks 39 pixel/crop scenarios across EXIF 1–8, user
rotate/flip and work previews, plus two reopen cases; crop-only work keeps its
original bytes. No API, storage, native or media lifecycle contract changed.
The reported work-only right shift was not reproduced and received no speculative fix.

## 2026-11-05 — Authorization audit (Partial)

`admin-moderation.service.ts` and `admin-user.service.ts` recheck the current active admin under actor row locks; six HTTP role/ban race regressions now reject unauthorized queued writes. `image-upload-policy.ts` requires API preview revalidation; four revoke/header regressions cover hide/delete/suspension/ban. API integration 630 passed (602 general + 28 isolated auth-abuse), API unit 1156 passed, client cache/commerce 161 passed; browser smoke and live storage/CDN remain Needs verification. [Matrix, findings and limits](../audits/current/2026-11-05-AUTHORIZATION-AUDIT.md). W5 code and production untouched.

## 2026-11-05 — Authorization second pass (Partial)

`AdminModerationService.updateSellerStatus` uses `FOR NO KEY UPDATE` to permit revoke-operation FK checks while excluding profile writers. A real HTTP/DB same-admin ban/suspension cycle changed from [200,500] to [200,200]; four catalog proposal role/ban races, two-admin moderation, ETag/hide and five historical-bid states are covered. Full API integration 642 passed (one W5 browser smoke skipped), API unit 1156 passed, Worker 46 passed; filtered build/typecheck/lint passed. [Audit](../audits/current/2026-11-05-AUTHORIZATION-AUDIT.md) recalibrates F1 to P2, records measured cache cost and keeps live storage/native/browser-history policy gaps Partial.

## 2026-11-05 — Authorization review cleanup (Implemented)

`admin-user-emergency.integration.spec.ts` and `moderation.integration.spec.ts` await pending HTTP requests in unconditional cleanup before fixture reset. `getImageCacheControl` no longer accepts unused `kind`; image, portfolio and seller controllers retain the same public/private headers, covered by two distinct policy cases. Filtered build/typecheck/lint and 22 HTTP/DB tests passed; 1152 API unit tests passed (four redundant kind-only cases removed). The initial unit run hit sandbox localhost EPERM; the permitted rerun passed.
