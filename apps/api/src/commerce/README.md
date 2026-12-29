# Commerce: from listing to handover

This module coordinates direct sales. An **ACTIVE order is a reservation**, not proof of payment. Bidplace does not transfer money or verify payment. [Product rules](../../../../docs/launch/COMMERCE.md) are the business reference; the details below explain how to change this code without losing an existing promise.

## Admission vs settlement

Both release switches default to off. A published legal pack and the appropriate switch are required to create a listing or a new commitment. Resolve the pack **before** the database transaction. Under the shared trade/publication gate, re-read DB time, the bound account/session, work visibility, ownership, required contacts, accepted terms, and the buyer's cap of three active orders/auction leads. Do not fetch a file, send an email, or call object storage inside this transaction.

- **Listings and bids:** public reads require a visible work. Bids use integer minor currency units and the listing's frozen rule version. A key replay returns the accepted bid with a fresh view of the visible lot; it cannot reveal a hidden work. A buyer may make ten new bid attempts per lot per minute, separately from the account-level request limit. A duplicate accepted key is not a new bid.
- **Auction closing:** database time, not the last Tick run, determines whether bids are open. Under the same gate the closer settles due auctions exactly once: no valid bid means no order; a valid winner gets one reservation. Pausing new admissions does not invalidate previously accepted bids. The closer does not select a replacement after a failed handover.
- **Fixed purchase:** lock, recheck session, look up the buyer's own key, then admit a new purchase if eligible. The confirmed amount and normalized comment must match on replay. The order and ended listing commit together. The original reservation acknowledgement remains available after pause, settlement or hide; use the private order detail for today's outcome.

## Facts, contacts and corrections

`order-snapshot.ts` is the only order factory, shared by fixed purchases and auction close. It records the original listing, bid (if applicable), participants, price, contact deadline, work title/public ID, seller name and exact retained private cover. A missing retained preview aborts the transaction. An order, a deal code or a public work ID is not a credential.

`order-view.ts` restricts order reads to a bound participant or administrator. Read currently declared contacts; never substitute login email, and respect the author's opt-out. Only the participants can fetch a completed receipt. It names the original work and exposes only its exact retained private preview, not a source file. Private responses are not cacheable.

A seller confirms completion or failure. A buyer may explicitly refuse, but cannot mark a sale, and a seller cannot impersonate buyer refusal. Reaching the contact deadline permits reporting no contact; it never completes a sale. A moderation review marker keeps an active reservation under administrator control, even after an account or work returns. Failure leaves the old listing ended: relisting is a new, explicit author action.

The staff review queue lists active reservations with existing moderation markers, sorted by contact deadline. It does not expose freeform moderation notes across the queue; the individual administrator-only order detail shows the latest recorded review reason. Settling an item removes it from the bounded queue. An administrator corrects the actual outcome with a reason and the outcome they reviewed (including failure reason/fault on a failed order). A stale conflicting decision gets 409; an identical outcome is a no-op. A previously failed order cannot become completed over a new open listing, active reservation or completed sale of that work. The correction and its audit event commit together.

## Reports

A participant may open one report at a time per order while active or within 14 days of its terminal outcome. Only new accepted reports consume the five-per-hour user allowance; the separate per-account request guard limits malformed and duplicate traffic before the trade gate. Admin resolution records who decided, why and when; resolving a report does **not** close the order, issue a strike, reassign a sale or send a notification. Use the separate audited order action when needed.

Start with `test/integration/commerce-orders.integration.spec.ts` for the HTTP/PostgreSQL evidence: concurrency, immutable replay, cap, stale session, privacy, deadline/refusal, relist conflict, moderation, corrections and report limits. The same outcomes must hold with more than one API process.
