# Twiggy architecture

**Implementation status · 24 December 2026.** The production deployment uses the deterministic controller. The local server also supports [GPT-4.1 mini routing](apps/server/src/genie/openai.ts) and [Qwen search](apps/server/src/genie/model.ts). Both have been tested with live inference.

## Design decisions

The core invariant is that the order placed must be the same eligible basket a specific user just reviewed. The architecture keeps that invariant independent of the model, the transport and the number of open browser tabs.

| Decision | Reason | Trade-off and signal to revisit |
| --- | --- | --- |
| Modular monolith with one PostgreSQL database | One transaction can consume consent, create an order and record the first event. One deployment keeps the demo reproducible. | A model outage must leave external MCP usable. Separate the agent process if measured contention affects checkout. |
| Typed model proposals and a deterministic controller | Natural language handles intent and follow-ups. Code controls consent, spending limits and writes. | Under uncertainty the controller may ask an extra question. Measure unnecessary clarification on unambiguous cases. |
| Relational search with exact constraints | With 3,000 dishes we can check every relevant candidate, explain rejection reasons and reproduce ranking. | Test name matching on paraphrases. Consider semantic retrieval only if measured misses justify it. Recheck every retrieved item. |
| Committed event rows plus SSE | Order changes and replay history share a transaction. A disconnected browser can catch up. | Measure event lag and database load before adding a broker. |

## Request paths

```mermaid
flowchart LR
    W[React web app] -->|session cookie| A[Express API]
    A -->|chat stream| G[Genie orchestrator]
    G -->|bounded tool selection| L[Model provider]
    G -->|official MCP client with user credential| M[Streamable HTTP /mcp]
    X[Inspector or external assistant] -->|Bearer token| M
    M --> C[Commerce service]
    A -->|authenticated REST| C
    C --> P[(PostgreSQL)]
    S[Status simulator] --> C
    C -->|order events| A
    A -->|authenticated SSE| W
```

Serve the built Vite app and Node API from one origin. Run a long-lived Node process with HTTPS at the edge, persistent PostgreSQL and streaming enabled. Genie makes a real HTTP round trip through MCP. This adds latency but exercises the same schemas, authentication and business rules as an external client. Release database connections before every network call, including calls back into this service.

## Boundaries

- `packages/contracts` owns schema definitions. `packages/commerce` owns business logic, persistence and the status simulator. Neither imports web, Genie or MCP transport code.
- `apps/server` authenticates requests. The MCP adapter invokes scoped commerce operations. The OpenAI adapter sends the current shopping message, system instructions and tool definitions. Qwen receives unmatched messages and a fixed dish vocabulary. Neither adapter supplies database fields, cart identifiers or consent credentials.
- `apps/web` renders server state, including the confirmed price and ETA. `evals` exercises the deployed interfaces. No test expectations enter the model context or seed tables.
- Restrict outbound MCP calls to a configured service URL. Bound model turns, latency and retries. After uncertain writes, inspect current state before another attempt. Log correlation IDs, durations and error codes with credentials, addresses and confirmation IDs removed.

## How Genie decides

1. **Read the turn.** Authenticate the conversation and deduplicate its client turn ID. Handle an explicit approval or decline against the referenced visible card before calling the model. A delayed message cannot be attached to a newer card. A mixed turn such as “yes, make it two” is an edit.
2. **Resolve intent.** Local rules extract food terms, quantities, limits and exclusions. OpenAI can propose one strict function call for search, viewing the cart, tracking the last order or clarification. A validated proposal may tighten constraints. The server owns the current cart and last order reference. An inferred dish requires “add this” before writing. Approval, cancellation, direct edits, and checkout recovery run outside the model. Invalid proposals leave the cart untouched.
3. **Find feasible dishes.** Within the delivery city require an open restaurant and a single dish satisfying every filter. Evaluate the resulting whole cart, including quantity. Use the [documented ETA calculation](packages/commerce/AGENTS.md). Apply hard constraints before ranking. Prefer an exact requested match, then higher dish rating, shorter ETA, lower total and finally stable dish ID. Retain a reason for each exclusion.
4. **Choose or clarify.** If delegated a choice, select only from returned eligible IDs. If there is no match, say which constraints conflict and ask about one permissible change. Never offer to relax a profile allergy or diet. Resolve “make it two” against exactly one focused line or ask which line. Keep approval and cancellation outside model control.
5. **Render facts.** Validate every proposed write against the active turn and use the expected cart revision. Render IDs, prices, ETA, allergy labels, preview and order outcomes directly from structured results. Expose a short explanation such as “₹272 total · 19 min · spice 4/5 · no peanut listed”. Make clear that ingredient data cannot establish kitchen cross-contact safety.

For example, in the supplied Bengaluru dataset, one D2114 at ₹272 meets the spicy vegetarian request under ₹300 within 30 minutes. Two cost ₹544. On “make it two”, reject the change before mutation and ask about the cap. If accepted, an explicit one-order budget change must also cover the ₹500 default. Preview afresh. A generic yes to the budget question is never a checkout event.

### Interpreting multiple constraints

The local parser binds each numeric limit to its unit before comparing bounds. It takes the lowest price and shortest ETA separately. Strict upper bounds drop one rupee or one minute because catalogue values are integers. Coordinated allergen lists can have a shared prefix or suffix, as in “no peanuts, dairy, and eggs” and “peanut and dairy free”. A recognized allergy declaration with an unsupported ingredient stops before a cart edit. These patterns cover a limited vocabulary. Stored profile rules apply independently in commerce.

### Checkout display

The cart and current approval combine profile exclusions with the cart constraints using the shared `tighten` function. They display the server’s effective budget. Older cart revisions arriving from focus refresh, group polling or a chat stream cannot replace a newer revision in the current session. A changed revision removes the previous approval action and offers a new review. Commerce verifies each submission independently.

## Combined orders and numbered choices

Genie removes known exclusions before splitting food lists. The controller sends two to six terms to `search_restaurants`. Each candidate venue supplies its least expensive eligible entry per term. The controller multiplies quantities, compares full prices against the remaining budget, and sends one `add_to_cart` request with the observed revision. Commerce applies all increments to an in-memory quantity map under the existing database lock, checks the complete cart and writes one revision. Only then can Genie request a preview. An over-budget draft can be corrected by position while the cart revision is unchanged.

For comparisons Genie keeps the catalogue’s first relevant match and chooses distinct price and speed alternatives from the returned dishes. Explicit price, ETA or rating requests sort eligible dishes before the three-per-venue limit. A numbered selection resolves only against the current server-side suggestion. A new turn consumes that suggestion. The UI can display previous options but disables their add controls.

## Live status and personalization

The browser merges the receipt’s event history with authenticated SSE updates by order ID and stage. Only observed server timestamps mark a step complete. During a disconnect, EventSource resumes with the event cursor. A manual status request uses chat and the same authenticated tracking tool. The simulator clock is independent of catalogue delivery ETA.

Weather is opt-in through a weather request. Only one of six fixed coordinate pairs reaches Open-Meteo. Concurrent requests share one lookup per city. Successful readings last 15 minutes. After a provider failure or 3.5-second timeout, Genie falls back to meal-time suggestions and allows a fresh lookup after one minute. Temperature and precipitation can reorder eligible candidates, never broaden a filter or write a cart. Results reflect city conditions and do not describe the delivery address.

Recommendation history excludes cancelled and forgotten orders. Recent delivered lines supply frequency and recency, followed by an affinity tie-break for cuisine, restaurant and spice. Exact requests, explicit sorting and time-of-day matching take priority. Reset stores exclusions for the user’s existing delivered IDs. It does not erase receipts or chat. Skipping a suggested choice changes only the active comparison.

## Recommendation ranking

The optional `search_restaurants.preference` changes ranking before the top three dishes per venue are selected. The authenticated owner is supplied by commerce. The database query counts each exact dish once per delivered order in the last 30 deliveries. It excludes cancelled and in-progress orders and does not use chat transcripts. `usual` ranks eligible repeats by frequency and then recency. `last` restricts the search to one delivered order. Both use current prices and delivery estimates. A repeated dish is offered as one serving by default, never a duplicate checkout.

For meal suggestions, a shared India-time clock maps the hour to a meal period. After all mandatory filters, exact names take priority, then a dish-name match for the period, delivery frequency and recency, rating, ETA, price and stable ID. If no meal-specific match exists, the best eligible dish can still be suggested. This is a heuristic. It does not infer dietary suitability. The client only enables **Add this** at the suggested revision. The server stores the proposed dish, quantity and restrictions and checks the revision again on add. Placement always requires a fresh preview.

## Group order permissions

The host shares an add-only invitation for one restaurant. A 32-byte random secret travels in the fragment and authenticated request body. PostgreSQL stores only its digest. Creation replaces an earlier link. A visitor uses their own guest or account identity. No host credentials, orders, private preferences or conversation are returned.

The service locks both profiles in sorted order and rechecks the invitation under lock. It filters the host menu against the contributor's restrictions and accepts a single serving at the observed revision. The same `basket` function used by MCP validates the basket and revokes outstanding checkout permissions within that transaction. Concurrent edits cannot silently overwrite a newer basket. When the restaurant changes or the basket is cleared, the invitation is deleted in the same transaction. Stopping sharing preserves contributed items.

Each guest serving has an append-only sequence number while in the cart. Removing quantities trims guest rows beyond the retained count, newest first. The same transaction checks the guest allowance by authenticated actor, independent of nicknames and invite replacement. The host’s share is the current basket less the guest totals. Receipts remain host-owned. Contributor rows are removed on checkout or cart clearing. These are planning subtotals, not settlements.

## Relational model

The [initial migration](packages/commerce/migrations/001_commerce.sql) creates commerce records. [Migration 002](packages/commerce/migrations/002_genie.sql) adds one conversation per owner, card bindings and unique turn IDs. The controller reserves a turn in a short transaction before making any network calls. A 90-second lease prevents overlapping requests. Completed retries return the stored reply. The MCP client uses a temporary loopback credential tied to the owner and card, discarded when the turn ends. The pending confirmation secret lives only in server memory. After a restart request a fresh preview.

| Records | Invariants |
| --- | --- |
| users, profiles, credentials | Unique account identity, expiring revocable session or bearer token digest, diet, allergen set, city, address, coordinates, default budget and profile revision |
| restaurants, dishes | Original text IDs, foreign key on restaurant, exact integer prices, structured food attributes and availability. Index city, restaurant and common filters. |
| carts, cart_items | One active cart per user, one restaurant per nonempty cart, positive quantities, unique dish per cart and monotonic revision |
| previews, challenges | One stable preview reference per quote. Each challenge has a distinct confirmation digest, owner, audience, stage, expiry and state. At most one active challenge per cart. |
| orders, order_items | Unique successful preview reference across both stages, owner, immutable item and price snapshots, address, ETA, status and transition timestamps |
| order_events | Unique ordered events per order for replay after disconnect. Authorize through the parent order. |
| conversations, turns | Owner, focused dish, request constraints, pending action and card reference. Unique conversation and client-turn pair. Keep model messages separate from user authorization events. |

Use migrations, database constraints and transactions. Scope object lookups by authenticated owner before returning data. Never rely on IDs being hard to guess. Keep public test users isolated from real accounts and simulated orders isolated from payments.

## Why checkout belongs in code

Separate three identifiers. A public `preview_ref` correlates the quote with a later receipt. A Genie `card_id` ties a user reply to a specific rendering and approval stage. A secret `confirmation_id` is required by the commerce service to authorize that stage. The first two can never substitute for the third.

```mermaid
stateDiagram-v2
    [*] --> AwaitingApproval: preview
    AwaitingApproval --> Placed: valid approval up to INR 2000
    AwaitingApproval --> AwaitingExtra: valid approval above INR 2000
    AwaitingExtra --> Placed: second valid approval
    AwaitingApproval --> Invalidated: changed or declined or expired
    AwaitingExtra --> Invalidated: changed or declined or expired
    Invalidated --> [*]
    Placed --> [*]
```

The [policy](packages/commerce/src/checkout.ts) takes an authenticated approval, the challenge resolved from its secret, and a freshly evaluated cart. It returns a decision to reject, rotate the challenge or commit. The [database adapter](packages/commerce/src/orders.ts) performs the writes.

1. Lock the owner's profile and cart, then resolve and lock the matching preview and challenge by owner and secret digest. Read-lock the restaurant and dishes in ID order. Check expiry using the current clock after any wait.
2. Re-evaluate eligibility, budget and availability on locked rows. Build a canonical quote with lines sorted by dish ID. Require an exact match, including profile, cart and request revisions. Any address edit increments the profile revision. An edit followed by an undo still invalidates the prior approval.
3. For an allowed decision, conditionally consume the active, unexpired challenge. Require exactly one updated row. Rotation creates the second challenge with a different secret and card, retaining the original five-minute deadline. Commit creates one order, immutable lines, its initial event and a new empty cart revision. A unique order constraint on the preview reference covers both stages.
4. Commit before acknowledging the result. Roll back all effects on failure. Never keep a transaction open while waiting for the user. See the [wire protocol](docs/CONTRACT.md#confirmation-protocol).

Genie can observe a later human turn. An external bearer client controls its own conversation. The server can verify an issued confirmation and enforce two distinct high-value steps. It cannot independently establish what another assistant showed a human. Document the client responsibility in tool descriptions.

## Failure handling

| Failure | Recovery | Required evidence |
| --- | --- | --- |
| Response lost after committing an order | Use read-only `track_order` with the saved `preview_ref`. If unresolved, show a pending check and reconcile before another write. Never issue a new order automatically. | Drop the first response after commit. Retrieve one receipt and reject the old confirmation. |
| Lost response after challenge rotation or server restart | Keep Genie confirmation secrets only in short-lived server memory. If missing, reconcile the receipt and require a new preview and approvals. Revoke the prior challenge when replacing it. | Restart between approvals. An old reply cannot authorize the replacement. |
| Two clients approve simultaneously | Serialize on the same cart and conditionally consume once. | Race two independent database connections. Assert one order and one placement event, or one rotation for a high total. |
| Model timeout or malformed proposal | Ask for a specific dish without editing the cart. Record the failed attempt and report unknown usage if missing. | Integration tests inject a 503, malformed arguments, extra calls, a price override and a placement proposal. |
| Cancel and simulator tick race | Both lock the order and enforce transitions against the persisted status. | Assert exactly one legal history, including no transitions after cancellation. |

## Phase 2 operational checks

The group planner enumerates integer splits of 2–12 servings between pairs from up to three affordable dishes per venue. It sorts by balance, total then slowest ETA. Scope is one restaurant and one profile. The host must explicitly select the bundle before an atomic add and a fresh checkout preview. Cuisine comparison picks one affordable dish per distinct cuisine.

The supplemental suite tests an offline ranking variant after filtering. Preference uses similarity to spice 2 (30%), then rating (20%), remaining budget (20%), speed (15%), prior deliveries (10%) and breakfast fit (5%). With no history it changed five of six city winners. No preference labels established an improvement, so the release retains deterministic sorting.

Hashed static assets support immutable caching. Personal responses retain no-store. LOG_REQUESTS=1 adds tool names, timing, success flags and the chat request ID. Shutdown ends lingering HTTP connections after ten seconds. Weather retries one 502/503/504 within the original timeout. A 429 opens a cross-city cooldown of at least a minute, including numeric Retry-After. No checkout retry is added.

The supplemental restore rehearsal transfers synthetic purchase records into a separately migrated and seeded test schema, checks full row equality, resets the event sequence and inspects the history query plan. It excludes credentials and is not a production backup. On 30 synthetic receipts PostgreSQL chose a sequential scan (0.049 ms execution on one local run). This does not establish production throughput.

## Evidence for review

Run `npm ci` and `npm test` for the decision tests. Run `npm run test:integration` for the real database and HTTP boundary. The [integration cases](apps/server/test/integration.test.ts) cover auth, isolation, SDK discovery, ingredient restrictions, stale quotes, response recovery, rollback, expiry while waiting on a database lock, simultaneous confirmation and event history. They do not test a live model or human consent.

For each live run record build revision, seed digest, model version and a redacted correlation ID per scenario. Correlate chat turn, MCP invocation, policy outcome and committed event. Measure model time separately from tool time and database time. Report violations even when the final response sounds correct. Use the [evaluation protocol](evals/AGENTS.md) and keep live measurements separate from unit tests.

## Simulation and delivery

The simulator records the next transition at placement and adds 15 seconds per step. A worker polls every second using row locks with `SKIP LOCKED`. Startup and status reads catch up overdue steps. Committed events stream through `GET /api/events` with owner and credential checks, a two-second polling interval and Last-Event-ID recovery. Chat uses newline-delimited JSON over `POST /api/chat`. A new chat clears visible history while preserving the cart and recent order reference.

## Decisions to revisit before deployment

The local Qwen3 0.6B Q8 model initially returned no tool calls on all seven exploratory requests. Its adapter now limits output to a menu vocabulary with a secondary relevance check. Production disables this generic adapter. OpenAI uses strict tools and no parallel calls or retries.

### Spending limits

The default router sends only unmatched requests to OpenAI. Full routing is opt-in. A PostgreSQL transaction takes an advisory lock and checks per-owner attempts, total spend and the Asia/Kolkata calendar day across all users. Each unique owner and turn pair references an existing chat turn. A committed reservation precedes the external call. The network request holds no database lock. A later update records the rounded-up estimate in microdollars. A timeout, crash or missing usage leaves the reservation charged against the limit. The ledger survives deploys and chat clearing, but database replacement resets it. Only GPT-4.1 mini is priced. The adapter bounds the serialized request to 4,600 bytes and output to 180 tokens. Recheck rates and request bounds before changing models.

The Render Blueprint initially deployed `2b9404a` on 24 December 2026. Release `9b4111e` added the AI budget ledger and `a10df30` added group invitations. One free Singapore web service hosts the SPA, HTTP API, simulator and MCP at `https://cravepilot-genie-1ib8.onrender.com`. It uses private PostgreSQL 17 in the same region, scheduled to expire on 23 January 2027. Automatic deployment and public model calls are disabled. Restarts discard in-memory confirmation secrets and require fresh previews. The public browser suite verifies group contribution, host checkout and link closure across separate sessions.
