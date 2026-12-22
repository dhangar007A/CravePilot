# Schema owner

Read [root instructions](../../AGENTS.md) and [the contract](../../docs/CONTRACT.md). Own shared schemas and protocol examples. Keep this package usable by both browser and server.

## Build

1. Define canonical diet, allergen, city, money, quantity, spice, ID, timestamp and order-state types in Zod. Keep API input validation separate from normalized internal representations. Accept leading zeroes in string IDs. Spice 0 must survive parsing.
2. Export strict input and output schemas per MCP tool, REST bodies, cart and quote snapshots, discriminated placement outcomes, stable errors and streaming events. Infer TypeScript types from the schemas. Keep secrets and database rows out of browser DTOs.
3. Make schemas discoverable via `tools/list`. Give every optional filter units and bounds. Make required fields clear, especially `confirmation_id`. Keep published JSON Schemas compatible with the selected official SDK version.
4. Add deterministic success and error fixtures. Verify cross-field rules, including replacement IDs and incompatible actions. Make additive changes where possible and update API, MCP, Genie, web and eval consumers together.

## Acceptance

- Round-trip the sample eval body, a valid cart, an empty cart, an expired preview error and both placement outcomes.
- Reject forged user IDs, client-supplied prices, unknown allergens, negative or fractional quantities and missing confirmation IDs. Ensure per-user and protocol errors remain distinguishable.
- Compare actual MCP discovery and returned structured payloads to the shared schemas. Fail CI on a missing tool or invalid response. Include a test for `eggetarian`.
- Keep dependencies limited to validation and shared types. No app imports, database clients, network calls or test answers.
