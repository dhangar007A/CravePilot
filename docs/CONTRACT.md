# Interface and safety contract

The brief fixes the token route, the authenticated MCP path, eight tool names and the requirement for a valid confirmation ID. The [shared runtime schemas](../packages/contracts/src/index.ts) define the implemented request and result shapes. Genie-specific behavior below is planned.

## Identity

`POST /api/eval/token` accepts a JSON body without prior login.

```json
{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}
```

Return HTTP 200 with `{"token":"<opaque-token>"}`. Each call creates an independent user and empty cart. Support `veg`, `jain`, `eggetarian` and `nonveg`. Accept profiles missing a budget in the sample runner. Use a documented ₹500 default for those profiles. Use a city-based simulated address when coordinates are absent. Never ask the evaluator for a password or an address.

The stateless Streamable HTTP endpoint accepts POST at exactly `/mcp`. Send `Authorization: Bearer <token>` on each request. Invalid credentials return HTTP 401. Authenticated GET and DELETE return 405. The eval token endpoint permits 120 requests per minute per IP. Browser signup and login share a 20-request limit per minute per IP. Both limits are process-local. No owner field is accepted in tool inputs.

## Tool shapes

Use snake_case, strict objects, integer INR and integer minutes. A question mark means optional. Publish actual input and output JSON Schemas for every tool. Use structured tool results with a readable text summary. Never put secrets in descriptions or examples.

| Name | Input fields | Success payload |
| --- | --- | --- |
| `search_restaurants` | `city?`, `query?`, `cuisine?`, `veg?`, `diet?`, `min_rating?`, `max_price?`, `max_eta_minutes?`, `min_spice?`, `max_spice?`, `exclude_allergens?`, `limit?`, `cursor?` | `restaurants[]` with a public `restaurant` and its top three matching `dishes`, plus `next_cursor` |
| `get_menu` | `restaurant_id`, optional dish filters as above | Restaurant identity, availability and `dishes[]` with original IDs, diet, Jain flag, allergens, spice, rating, price, prep and ETA |
| `add_to_cart` | `dish_id`, `quantity?`, `action?`, `replace_dish_id?`, `expected_revision?`, `constraints?` | Updated cart |
| `view_cart` | `{}` | Cart, including empty state |
| `preview_order` | `expected_revision?`, `constraints?` | Authoritative cart, masked destination, `preview_ref`, `confirmation_id`, `expires_at` and `requires_extra_confirmation` |
| `place_order` | `confirmation_id` | `status=PLACED` and `order`, or `status=NEEDS_SECOND_CONFIRMATION` and `approval` with a fresh `approval.confirmation_id` and the original expiry |
| `track_order` | Exactly one of `order_id` or `preview_ref` | Order identity, status, ETA, timestamps and history. A known own preview without a committed order returns `NO_RECEIPT_YET`. |
| `cancel_order` | `order_id` | Updated order with terminal `CANCELLED` status when allowed |

Cart fields include revision, restaurant, lines with item ID, name, quantity, unit price and subtotal, total, ETA, applicable limits and warnings. Order fields include `order_id`, immutable lines, total, status and ETA. REST errors include `code` and `message`. MCP domain errors set `isError: true` and include the code and a safe message in text. Tracking an owned preview before placement reports `NO_RECEIPT_YET` as a retryable error.

### Mutation semantics

- `add_to_cart` defaults to `action=add` and quantity 1. `set` changes the absolute quantity. `remove` removes the identified line. `replace` swaps out `replace_dish_id` for `dish_id` atomically and preserves quantity unless supplied. Require positive integers for supplied quantities. Reject conflicting fields and cross-restaurant additions without changing the cart.
- Enforce the stored profile on every path. Veg allows only `veg`. Jain also requires `jain_friendly=true`. Eggetarian allows `veg` and `egg`. Nonveg allows all three. Any profile allergen intersection blocks the dish. Reject unsupported safety inputs explicitly. Additional restrictions can narrow a profile.
- `constraints` can carry request-specific diet, excluded allergens, maximum total, spice range and ETA. Persist active restrictions across edits. Validate against the full resulting cart. Only an explicit user change may relax a request. A model cannot rewrite profile settings.
- Treat “under ₹300” as strictly less than ₹300 and “up to ₹300” as inclusive. Sum price times quantity with no hidden fees. A saved default budget guides search and blocks silent overruns. If exceeded, ask for a revised limit before continuing. For Genie, accept a deliberate one-order change in a separate user turn. External clients can direct the user to update their profile. A fresh preview is always required.

### Confirmation protocol

1. Recheck the complete cart, owner, availability, delivery location and constraints. Issue a random single-use ID expiring after five minutes. Supersede old previews. Bind it to user, cart revision, profile revision, full quote and approval stage.
2. Show item quantities, prices, total, ETA and destination. Genie waits for a separate explicit yes. Decline, edits, expiry or a changed quote invalidate pending consent. Never auto-confirm from a message that also changes the order.
3. A normal `place_order` requires this ID. For totals **greater than ₹2,000**, the first valid call consumes the initial ID, returns `status=NEEDS_SECOND_CONFIRMATION` with a new confirmation ID chained to that preview, and creates no order. Keep the original expiry and `preview_ref`. Display the exact amount and ask again. Only a later explicit approval can use the new ID. No boolean shortcut. ₹2,000 exactly needs one approval.
4. Recheck everything inside the placement transaction. A consumed, expired, missing, fabricated, stale or foreign ID cannot create an order. Concurrent retries produce at most one order. Cancellation is allowed in `PLACED` or `ACCEPTED`. Never advance a cancelled order.

### Stale replies and lost responses

The two Genie-specific requirements below are for the next milestone. External clients can already recover receipts using the third rule.

- Record a fresh non-secret `card_id` for each Genie approval step. A user approval turn carries the conversation ID, unique client turn ID and `reply_to_card_id`. The controller must match the pending card before it calls MCP. A delayed yes cannot migrate to the current card. Consume each client turn once.
- Bind Genie approvals to the authenticated server-side conversation and card through the internal credential context. The MCP arguments for placement remain exactly `{"confirmation_id":"..."}`. Public callers cannot set an approval stage, client identity or Genie context. The external path still requires a valid secret for each stage.
- Save the owner-scoped `preview_ref` before sending placement. On a transport timeout, use `track_order({"preview_ref":"..."})` to recover the existing order. A missing receipt can mean a transaction is still in progress. Reconcile under the cart lock before replacing a preview. Never treat a timeout as permission to place again. Reject unknown or foreign references identically. The reference grants no write authority.

### First client smoke test

Use the README token profile. Run `get_menu({"restaurant_id":"R001"})`, then `add_to_cart({"dish_id":"D0010"})` and verify the allergen error with an empty cart. Add `D0001` at ₹343, preview with `{}`, display the quote and wait for approval. Pass the returned ID to `place_order`, track the returned order and try replaying the same confirmation. Verify one order exists. Never paste live IDs into the public report.
