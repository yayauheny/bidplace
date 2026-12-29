# Admin moderation and manual account controls

Admin owns bounded private read models and deliberate staff actions, not a
second publication or trade workflow. The HTTP boundary requires a current
session and admin role; every sensitive mutation re-checks the actor's current
ACTIVE/ADMIN state and exact session version after acquiring the common
trade/publication transaction gate. No admin response is shared-cacheable.

## Moderation

`GET /admin/{seller-profiles,products}/summary` is the single cursor-paginated
queue. Rows represent the current Author or Work, sorted by `(updatedAt,id)`;
filters are actual domain states, literal text search is bounded. The detail
and history routes return the canonical owner projection and limited audit
history. Work detail includes the same compact author summary as the queue and
the saved category ID/name (null for a partial draft); history adds the current
actor nickname or null for a system event, not account email or historical role.
Private thumbnails are asset references, not object keys: the media
owner authorizes `/api/images/:assetId` for a current admin. No revision
comparison, approval of terms/categories, achievements, curator or analytics.

`PATCH …/:id/status` sends the current `expectedVersion` and reason when
limiting/returning content. `SellersService.moderate` and
`ProductsService.moderate` own the transaction, readiness, stale-version
protection, audit, and durable media publication/revocation. Admin never
performs a second status write or direct storage I/O. APPROVED records the
moderation decision; the owner projection's `publicationReady` reflects actual
current-generation delivery. A stale decision is a conflict, not a fallback to
an older revision.

## Account actions

- Exact email lookup, current account card, status ban/unban, trade block/unblock,
  explicit session revoke. Do not expose password hashes, sessions, challenge
  hashes, storage keys, private deal contacts, scoring/strike records.
- Status, trade hold and revoke target only ordinary users, never self or admin.
  Status/hold are idempotent actual state transitions; an unchanged state
  changes neither version nor audit. Hold is independent of account ban, has no
  automatic expiry, and remains in effect on unban; both the timestamp and
  reason are set or cleared together.
- Ban and session revoke acquire the trade gate then the auth-abuse gate,
  invalidate account-bound challenges and increment session version in the same
  transaction. Session revoke uses a stable request key stored as a unique
  `audit_events.eventKey`, so retries cannot increment the version again; reuse
  with different target/reason conflicts. No generic action ledger.
- Ban always protects the account even with existing sale facts, suspends its
  author via the Author owner and schedules exact-public-generation revocation.
  Unban restores account access only, never old public media/sale visibility.
  Re-publication requires a deliberate fresh moderation decision.
- A trade hold prevents new buyer commitments; it never withdraws accepted
  bids or existing orders. An account ban also cancels the seller's open
  listings and voids that user's bids on unfinished auctions. Each affected
  auction is repriced from the best remaining valid bid (or its starting
  price). If reinstating a valid leader takes them over the cap, staff receive
  an audit marker; the valid bid is not silently discarded.
- Staff archive/suspension cancels open sales of the affected work/author.
  Existing active orders remain unchanged, with a reasoned audit marker for
  staff review. Closed auctions, orders and their private receipt evidence are
  never rewritten. Unban or reapproval does not resurrect cancelled sales.
  These set-based writes happen in the same transaction as the moderation
  decision, serialized with bids, purchases and settlement.

Tests use disposable PostgreSQL schemas and actual HTTP sessions. Cover stale
admin/author review, literal search and stable bounded cursors, authorization,
manual holds and duplicate actions, proof/session revocation, open-sale ban and
retained private media, and correct audit outcomes. Storage workers run outside
transactions; real CDN purge is a separately verified release requirement.
