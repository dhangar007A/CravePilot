# Twiggy architecture

**Design proposal · December 2026.** This describes the intended implementation. Track delivery in [the plan](docs/BUILD_PLAN.md). Update the diagram and decisions after integration.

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

Serve the built Vite app and Node API from one origin. Run a long-lived Node process with HTTPS at the edge, persistent PostgreSQL and streaming enabled. All three logical components remain independently testable. An HTTP round trip between Genie and MCP makes authentication, schemas and error handling observable exactly where external clients encounter them.

## Boundaries

- `packages/contracts` owns schema definitions. `packages/commerce` owns business logic, persistence and the status simulator. Neither imports web, Genie or MCP transport code.
- `apps/server` resolves credentials and exposes HTTP routes. The MCP adapter translates typed inputs into scoped service calls. Genie receives a short-lived credential bound to the signed-in user, available only on the server. The model sees allowed fields and tool results with secrets removed.
- `apps/web` renders server state, including the confirmed price and ETA. `evals` exercises the deployed interfaces. No test expectations enter the model context or seed tables.
- Restrict outbound MCP calls to a configured service URL. Bound model turns, latency and retries. After uncertain writes, inspect current state before another attempt. Log correlation IDs, durations and error codes with credentials, addresses and confirmation IDs removed.

## Proposed relational model

| Records | Invariants |
| --- | --- |
| users, profiles, credentials | Unique account identity, expiring revocable session or bearer token digest, diet, allergen set, city, address, coordinates, default budget and profile revision |
| restaurants, dishes | Original text IDs, foreign key on restaurant, exact integer prices, structured food attributes and availability. Index city, restaurant and common filters. |
| carts, cart_items | One active cart per user, one restaurant per nonempty cart, positive quantities, unique dish per cart and monotonic revision |
| previews | Opaque random ID stored as a digest, owner, state, expiry, cart and profile revisions, quote snapshot, active constraints and approval stage |
| orders, order_items | Unique successful preview reference, owner, immutable item and price snapshots, address, ETA, status and transition timestamps |
| order_events | Unique ordered events per order for replay after disconnect. Authorize through the parent order. |
| conversations, turns | Owner, focused dish, request constraints, pending action and preview reference. Keep model messages separate from user authorization events. |

Use migrations, database constraints and transactions. Scope object lookups by authenticated owner before returning data. Never rely on IDs being hard to guess. Keep public test users isolated from real accounts and simulated orders isolated from payments.

## Why checkout belongs in code

A generated answer cannot enforce freshness, ownership or single use across multiple clients. Preview locks in what the user saw. At placement, lock the affected records in a consistent order, verify the current quote and approval stage, consume the preview, insert one order with snapshots, write its initial event and clear the cart in one transaction. Roll back together. A unique constraint prevents duplicate orders under a retry or race. See [checkout protocol](docs/CONTRACT.md).

Genie can observe a later human turn. An external bearer client controls its own conversation. The server can verify an issued confirmation and enforce two distinct high-value steps. It cannot independently establish what another assistant showed a human. Document the client responsibility in tool descriptions.

## Simulation and delivery

Store absolute transition deadlines at placement using a clock supplied to the service. A periodic worker advances due rows under a transaction and emits committed events. Catch up on startup and on status reads. Tests advance a fake clock. Cancellation is terminal. Reconnect with a last event ID and reconcile with `track_order`. Keep SSE subscriptions scoped per user and release them on disconnect.

## Decisions to revisit before deployment

Choose a model after testing structured tool calls, Hinglish, cost and latency. Choose a host that supports long-lived HTTP streams and persistent database connections. Record the actual model, host, simulator interval, rate limits, retention and remaining limitations here when measured.
