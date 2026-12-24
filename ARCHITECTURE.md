# Twiggy architecture

**Implementation status · 24 December 2026.** The [React client](apps/web/src/main.tsx), [Genie controller](apps/server/src/genie/controller.ts), [MCP adapter](apps/server/src/mcp/adapter.ts), [commerce service](packages/commerce/src/service.ts) and PostgreSQL simulator run locally. The optional [model adapter](apps/server/src/genie/model.ts) supports a loopback Qwen runtime and a separate Chat Completions function-calling interface. Only the local model has been exercised with real inference.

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
- `apps/server` resolves credentials and exposes HTTP routes. The MCP adapter translates typed inputs into scoped service calls. Genie receives a short-lived credential bound to the signed-in user, available only on the server. The optional model receives the unmatched request text, system instructions and a constrained search schema. Local inference also receives a fixed list of supported dish terms.
- `apps/web` renders server state, including the confirmed price and ETA. `evals` exercises the deployed interfaces. No test expectations enter the model context or seed tables.
- Restrict outbound MCP calls to a configured service URL. Bound model turns, latency and retries. After uncertain writes, inspect current state before another attempt. Log correlation IDs, durations and error codes with credentials, addresses and confirmation IDs removed.

## How Genie decides

1. **Read the turn.** Authenticate the conversation and deduplicate its client turn ID. Handle an explicit approval or decline against the referenced visible card before calling the model. A delayed message cannot be attached to a newer card. A mixed turn such as “yes, make it two” is an edit.
2. **Resolve intent.** Local rules extract known menu terms, quantities, limits and lists of exclusions. After a dish clarification, intersect retained constraints with the reply and cart policy. An optional provider can propose one `search_restaurants` query. Validate the exact function, cardinality and argument shape. The controller supplies filters and pricing from trusted state. Show inferred choices as suggestions and require an explicit “add this” before writing. Profile fields, catalogue data and checkout credentials stay outside the prompt.
3. **Find feasible dishes.** Within the delivery city require an open restaurant and a single dish satisfying every filter. Evaluate the resulting whole cart, including quantity. Use the [documented ETA calculation](packages/commerce/AGENTS.md). Apply hard constraints before ranking. Prefer an exact requested match, then higher dish rating, shorter ETA, lower total and finally stable dish ID. Retain a reason for each exclusion.
4. **Choose or clarify.** If delegated a choice, select only from returned eligible IDs. If there is no match, say which constraints conflict and ask about one permissible change. Never offer to relax a profile allergy or diet. Resolve “make it two” against exactly one focused line or ask which line. Keep approval and cancellation outside model control.
5. **Render facts.** Validate every proposed write against the active turn and use the expected cart revision. Render IDs, prices, ETA, allergy labels, preview and order outcomes directly from structured results. Expose a short explanation such as “₹272 total · 19 min · spice 4/5 · no peanut listed”. Make clear that ingredient data cannot establish kitchen cross-contact safety.

For example, in the supplied Bengaluru dataset, one D2114 at ₹272 meets the spicy vegetarian request under ₹300 within 30 minutes. Two cost ₹544. On “make it two”, reject the change before mutation and ask about the cap. If accepted, an explicit one-order budget change must also cover the ₹500 default. Preview afresh. A generic yes to the budget question is never a checkout event.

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

## Evidence for review

Run `npm ci` and `npm test` for the decision tests. Run `npm run test:integration` for the real database and HTTP boundary. The [integration cases](apps/server/test/integration.test.ts) cover auth, isolation, SDK discovery, ingredient restrictions, stale quotes, response recovery, rollback, expiry while waiting on a database lock, simultaneous confirmation and event history. They do not test a live model or human consent.

For each live run record build revision, seed digest, model version and a redacted correlation ID per scenario. Correlate chat turn, MCP invocation, policy outcome and committed event. Measure model time separately from tool time and database time. Report violations even when the final response sounds correct. Use the [evaluation protocol](evals/AGENTS.md) and keep live measurements separate from unit tests.

## Simulation and delivery

The simulator records the next transition at placement and adds 15 seconds per step. A worker polls every second using row locks with `SKIP LOCKED`. Startup and status reads catch up overdue steps. Committed events stream through `GET /api/events` with owner and credential checks, a two-second polling interval and Last-Event-ID recovery. Chat uses newline-delimited JSON over `POST /api/chat`. A new chat clears visible history while preserving the cart and recent order reference.

## Decisions to revisit before deployment

The local Qwen3 0.6B Q8 model initially returned no tool calls on all seven exploratory requests. For the loopback alias `genie-qwen`, llama.cpp now constrains output to one term or `unclear`. Enum decoding alone can force an unrelated choice. The controller also checks for a related word or a supported Devanagari dish name. A proposal can initiate a search, then the user must explicitly choose the suggestion. Text outside these patterns can still be misunderstood. The model never receives stored credentials or checkout IDs. The external function-calling path is covered with a fixture only.

The Render Blueprint deployed release `2b9404a` on 24 December 2026. One free Singapore web service hosts the SPA, HTTP API, simulator and MCP endpoint at `https://cravepilot-genie-1ib8.onrender.com`. It uses a private free PostgreSQL 17 database in the same region, scheduled to expire on 23 January 2027. Automatic deployment and model calls are disabled. Server restarts discard in-memory confirmation secrets and require fresh previews. Simulated orders and chat state persist in PostgreSQL. The public SDK test verified authenticated discovery, checkout, cancellation and SSE reconnection.
