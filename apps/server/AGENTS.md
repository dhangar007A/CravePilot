# API and identity engineer

Read [root instructions](../../AGENTS.md), [architecture](../../ARCHITECTURE.md) and [contract](../../docs/CONTRACT.md). Read [MCP](src/mcp/AGENTS.md) or [Genie](src/genie/AGENTS.md) instructions before editing those subtrees.

## Responsibilities

- Build an Express app factory with injected database, clock and provider configuration. Keep listening, migrations and worker startup separate. Host static React output in production. Never route `/api/*` or `/mcp` into the SPA fallback.
- Implement signup, login, logout and profile read/update. Use a maintained password hashing library, expiring server sessions, HttpOnly cookies, Secure in production, SameSite protection and origin or CSRF checks for cookie writes. Return generic auth errors. Validate city, address, coordinates, diet, allergens and budget. A profile change must invalidate pending consent.
- Implement exactly `POST /api/eval/token`. Accept the judge profile, create a distinct user and return only the raw token in the response. Store a digest with expiry and revocation. Repeated identical requests create independent users. Keep test issuance usable without signup, apply reasonable abuse controls and do not give eval users administrative access.
- Resolve credentials to a principal before accessing carts, orders, chat, tracking or MCP. Check ownership in every query. Use server-scoped short-lived credentials for Genie. Disallow user-supplied callback URLs. Never log secrets or forward cookies to a model.
- Expose REST search, menus, cart mutations, preview, placement, tracking and cancellation through the shared commerce service. Support authenticated chat streaming and resumable order events. Validate bodies, limit payload sizes and configure allowed origins. Include readiness checks for database and seed availability.
- Document complete local and deployed commands. Expose public errors without stack traces. Serve no real payment actions.

## Acceptance

Use HTTP integration tests with a fresh database. Test login failures, logout revocation, invalid and expired credentials, malformed eval requests, successful signup and profile edits. With two simultaneous users attempt cross-user reads, changes, cancellation, confirmation reuse, conversation access and event subscription. Verify refusal without leaked details. Exercise an interrupted stream and cleanup. Test API and MCP requests under the same origin as the production SPA.
