# Commerce and database engineer

Read [root instructions](../../AGENTS.md), [architecture](../../ARCHITECTURE.md), [contract](../../docs/CONTRACT.md) and [fixtures](../../docs/DATASET.md). Own the database migrations, seed, policy functions, transactions and order clock. Expose transport-independent functions taking an authenticated principal.

## Build in order

1. Seed the two staged catalogue JSON files using parameterized upserts inside a transaction. Validate foreign keys and IDs, report counts and fail clearly on malformed data. Never truncate user records or import eval expectations. Use a dedicated test database.
2. Centralize eligibility in a testable policy function. Combine profile and request restrictions by intersection of allowed diets and union of banned allergens. Treat missing safety data as ineligible. Apply it to matching, menu choices, cart additions, swaps, quantity changes, preview, placement and repeat orders. Permit removal of unsafe lines.
3. Apply cuisine, rating, veg, price, spice and ETA to the same qualifying dish within an eligible restaurant. Do not let a cheap dish and a different fast dish satisfy a single query. Search restaurant and dish names, rank deterministically with ID tie-breaks and support pagination. Only recommend available items. Require `is_open=true` for writes. Treat v1 as an availability snapshot and display hours as metadata, including overnight hours.
4. Compute distance with Haversine, Earth radius 6,371 km. For eval users use mean latitude and mean longitude of all 20 restaurants in their city. For addressed users use stored coordinates. Travel minutes are `ceil(distance_km * 60 / 20)`. Dish ETA is prep plus travel. For a single-restaurant basket use the maximum prep time plus one journey. These speed and batching assumptions are configurable.
5. Validate the entire proposed cart before committing a change. Scope all rows by owner and reject conflicting revisions. Increment the revision and revoke stale previews on every effective edit. Enforce integer totals and the agreed limits on the complete basket.
6. Implement the [confirmation protocol](../../docs/CONTRACT.md#confirmation-protocol) transactionally. A quote change or closure between preview and placement must block checkout. Persist order snapshots, events and status deadlines.
7. Drive `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` using a configurable demo clock. Handle cancellation races, restart recovery and duplicate worker ticks. Keep sellable ETA and accelerated demo timing distinct.

## Acceptance

Use [the checkout policy](src/checkout.ts) inside the [planned transaction](../../ARCHITECTURE.md#why-checkout-belongs-in-code). Keep eligibility and quote construction authoritative. Never deserialize trust decisions from a client. Add database integration tests for lock contention, expired approvals after a lock wait, response loss and rollback between challenge consumption and order insertion.

Run the seed twice and assert 120 restaurants and 3,000 dishes. Verify known ETA, city and cuisine boundaries, zero spice, direct allergen rejection, all diets, cross-owner access, simultaneous writes, rollback on rejected swaps and closed restaurants. Cover ₹1,999, ₹2,000 and ₹2,001 with unit fixtures. Use real catalogue cases for integration. Race two simultaneous placement attempts, then inspect the database for one order. Test expiry just before and at the deadline with an injected clock.
