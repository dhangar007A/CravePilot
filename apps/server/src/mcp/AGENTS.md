# MCP engineer

Read [root instructions](../../../../AGENTS.md), [server instructions](../../AGENTS.md) and [the contract](../../../../docs/CONTRACT.md). Own the official TypeScript SDK adapter, tool discovery and HTTP client smoke tests.

## Implementation

- Mount Streamable HTTP at `/mcp`. Use the SDK for protocol negotiation and JSON-RPC handling. Validate the bearer token on every supported method, including any resumed streams. Prefer stateless handling when possible. If sessions are used, bind each to its authenticated principal and clean up on disconnect or expiry.
- Register `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`. Keep the simple required calls working with just their documented inputs. Describe filters, units, side effects, confirmation responsibilities and recovery actions.
- Use the shared schemas for input and output. Validate structured content, provide a short text representation and expose recoverable failures as tool errors. Preserve protocol-level error handling. Never accept an override for user identity, order total, profile or consent.
- Project catalogue rows onto safe fields. Omit untrusted descriptions. Keep credentials and private addresses out of model-visible data. Give the authorized caller the confirmation ID needed for the next tool. Redact it from trace logs and display.
- Keep transports free of business logic. Every operation delegates to the same service used by REST. Never retain current user or mutable cart in a process-wide variable.

## Proof

Test both lookup modes of `track_order`. Simulate a dropped placement response, recover the order through `preview_ref` and verify foreign references behave like unknown references. A public reference cannot substitute for a confirmation secret.

1. Connect an official SDK client through a real HTTP socket, initialize and list all eight tools. Assert input and output schemas, then run the README smoke test.
2. Interleave two users on the same server. Reject missing bearer, foreign order access, fabricated IDs, changed cart, expiry, replay and high-value single approval. Confirm that failed calls leave state unchanged.
3. Repeat against the public URL in MCP Inspector. Check reverse proxy forwarding of authorization and MCP headers. Save a sanitized trace of discovery, rejection, preview and success. An in-process handler test alone does not prove remote interoperability.
