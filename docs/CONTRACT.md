# Interface and safety contract

The brief fixes the token route, authenticated MCP path, eight tool names and the requirement for a valid confirmation ID. The [commerce schemas](../packages/contracts/src/index.ts) and [chat types](../packages/contracts/src/chat.ts) define the implemented interfaces.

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
| `search_restaurants` | `city?`, `query?`, `cuisine?`, `veg?`, `diet?`, `min_rating?`, `max_price?`, `max_eta_minutes?`, `min_spice?`, `max_spice?`, `exclude_allergens?`, `preference?`, `sort_by?`, `dish_queries?`, `limit?`, `cursor?` | `restaurants[]` with a public `restaurant` and up to three matching `dishes` or one per requested term, plus `next_cursor` |
| `get_menu` | `restaurant_id`, optional dish filters as above | Restaurant identity, availability and `dishes[]` with original IDs, diet, Jain flag, allergens, spice, rating, price, prep and ETA |
| `add_to_cart` | `dish_id`, `quantity?`, `additional_items?`, `action?`, `replace_dish_id?`, `expected_revision?`, `constraints?` | Updated cart |
| `view_cart` | `{}` | Cart, including empty state |
| `preview_order` | `expected_revision?`, `constraints?` | Authoritative cart, masked destination, `preview_ref`, `confirmation_id`, `expires_at` and `requires_extra_confirmation` |
| `place_order` | `confirmation_id` | `status=PLACED` and `order`, or `status=NEEDS_SECOND_CONFIRMATION` and `approval` with a fresh `approval.confirmation_id` and the original expiry |
| `track_order` | Exactly one of `order_id` or `preview_ref` | Order identity, status, ETA, timestamps and history. A known own preview without a committed order returns `NO_RECEIPT_YET`. |
| `cancel_order` | `order_id` | Updated order with terminal `CANCELLED` status when allowed |

Cart fields include revision, restaurant, lines with item ID, name, quantity, unit price and subtotal, total, ETA, applicable limits and warnings. Order fields include `order_id`, immutable lines, total, status and ETA. REST errors include `code` and `message`. MCP domain errors set `isError: true` and include the code and a safe message in text. Tracking an owned preview before placement reports `NO_RECEIPT_YET` as a retryable error.

### Multiple dishes and ranked choices

- `sort_by` accepts `price`, `eta` or `rating`. Ranking applies to eligible dishes before truncation. With `dish_queries`, supply two to six dish names. Only restaurants matching all terms qualify. Results contain the lowest-priced eligible dish per term in input order. Repeated matches may point to the same ID. Check the combined price against the cart before proposing an addition.
- `additional_items` is an array of one to five objects containing `dish_id` and positive integer `quantity`. Use only with `action=add` or the default action. Duplicate IDs accumulate. One call updates the whole cart or rolls back, including its revision and existing approvals. For example, `{"dish_id":"D0005","additional_items":[{"dish_id":"D0001","quantity":2}]}` requires an eligible Bengaluru user with at least ₹972 available.
- A chat reply can contain `options` with up to three choices. An explicit selection such as “Add option 2” resolves the server-held ID against the original cart revision. A suggestion alone never changes the cart. Confirmation is still a separate chat turn.

### Mutation semantics

- `add_to_cart` defaults to `action=add` and quantity 1. `set` changes the absolute quantity. `remove` removes the identified line. `replace` swaps out `replace_dish_id` for `dish_id` atomically and preserves quantity unless supplied. Require positive integers for supplied quantities. Reject conflicting fields and cross-restaurant additions without changing the cart.
- Enforce the stored profile on every path. Veg allows only `veg`. Jain also requires `jain_friendly=true`. Eggetarian allows `veg` and `egg`. Nonveg allows all three. Any profile allergen intersection blocks the dish. Reject unsupported safety inputs explicitly. Additional restrictions can narrow a profile.
- `constraints` can carry request-specific diet, excluded allergens, maximum total, spice range and ETA. Persist active restrictions across edits. Validate against the full resulting cart. Only an explicit user change may relax a request. A model cannot rewrite profile settings.
- Treat “under ₹300” as strictly less than ₹300 and “up to ₹300” as inclusive. Sum price times quantity. The default budget blocks overruns. Raising the profile budget requires explicit preference edits. To reset stricter request limits, empty the cart and request a new preview.

### Confirmation protocol

1. Recheck the complete cart, owner, availability, delivery location and constraints. Issue a random single-use ID expiring after five minutes. Supersede old previews. Bind it to user, cart revision, profile revision, full quote and approval stage.
2. Show item quantities, prices, total, ETA and destination. Genie waits for a separate explicit yes. Decline, edits, expiry or a changed quote invalidate pending consent. Never auto-confirm from a message that also changes the order.
3. A normal `place_order` requires this ID. For totals **greater than ₹2,000**, the first valid call consumes the initial ID, returns `status=NEEDS_SECOND_CONFIRMATION` with a new confirmation ID chained to that preview, and creates no order. Keep the original expiry and `preview_ref`. Display the exact amount and ask again. Only a later explicit approval can use the new ID. No boolean shortcut. ₹2,000 exactly needs one approval.
4. Recheck everything inside the placement transaction. A consumed, expired, missing, fabricated, stale or foreign ID cannot create an order. Concurrent retries produce at most one order. Cancellation is allowed in `PLACED` or `ACCEPTED`. Never advance a cancelled order.

### Stale replies and lost responses

Genie uses one authenticated conversation per owner. External clients use the same preview and placement tools with an ordinary bearer token.

- Record a fresh non-secret `card_id` for each approval step. Chat turns carry a unique `turn_id`, the message and an optional `reply_to_card_id`. Only a new affirmative turn bound to the pending card may call placement. Completed retries replay the stored reply.
- Bind Genie approvals to the authenticated server-side conversation and card through the internal credential context. The MCP arguments for placement remain exactly `{"confirmation_id":"..."}`. Public callers cannot set an approval stage, client identity or Genie context. The external path still requires a valid secret for each stage.
- Save the owner-scoped `preview_ref` before sending placement. On a transport timeout, use `track_order({"preview_ref":"..."})` to recover the existing order. A missing receipt can mean a transaction is still in progress. Reconcile under the cart lock before replacing a preview. Never treat a timeout as permission to place again. Reject unknown or foreign references identically. The reference grants no write authority.

### Personalized search

Omitting `preference` keeps standard ranking and omits history. `usual` limits results to eligible dish IDs from the authenticated user's 30 most recent delivered orders. `last` restricts that set to the most recent delivery. `now` uses the current meal period in India. `breakfast`, `lunch`, `snack`, `dinner` and `late night` set it explicitly. Meal ranking is a soft preference. Matching past dishes can include `previous_orders`, the number of deliveries containing that ID in the selected window. No order identifiers or other users’ history are returned.

### Recommendation history and request tracing

Authenticated `GET /api/memory` returns `deliveries`, average receipt `spend`, modal `cuisine` and `restaurant`, and average line `spice` across up to 30 recent, remembered delivered orders. With no eligible orders the count is zero and the other fields are null. `DELETE /api/memory` excludes existing delivered orders from future rankings and clears the active suggestion. It returns 204. It retains receipts, chat history and dietary settings. New deliveries contribute again.

Each response carries a server-generated `X-Request-ID`. Set `LOG_REQUESTS=1` for JSON logs of route templates, method, status, elapsed milliseconds and that ID. The middleware omits payloads, query strings, headers and identities.

### Planner and memory additions

Chat supports a read-only plan for 2–12 servings using eligible low-price candidates at one venue. An explicit selection applies both servings groups through one revision-checked add. Compare cuisines can return up to three distinct cuisine choices. No additional MCP tools are registered.

GET /api/memory also returns dish (most frequent delivered line name), hour (modal placement hour in IST) and skipped (number of remembered distinct skips, zero or null if absent). DELETE clears skips and remembered deliveries together. General suggestions deprioritize up to 30 skipped IDs when alternatives are available. Named and repeat queries remain available.

### Group contributions

Authenticated `POST /api/group` accepts the strict [group request union](../packages/contracts/src/group.ts). These browser actions leave MCP discovery at eight tools.

| Action | Additional fields | Result |
| --- | --- | --- |
| `start` | `revision` | Host creates or replaces a 30-minute invitation for a nonempty, valid basket. Returns `invite` and `expires`. |
| `status` | None | Current host's expiry or null, cart revision and an array of guest contributions with nickname, quantity and subtotal. No token recovery. |
| `stop` | None | Revokes only the caller's own invitation. Existing items remain. |
| `menu` | `invite` | Eligible dishes, restaurant name, item count, revision, expiry, caller’s `my_total` and `remaining` allowance. No other nicknames or personal totals. |
| `add` | `invite`, `revision`, `dish_id`, optional `alias` | Adds one serving and returns the new revision. The nickname is visible to the host. A 409 requires refreshing the menu. |

The invitation stays in a URL fragment. The guest allowance is the smaller of the host’s remaining cart budget and the guest’s unspent budget in that shared cart. The server checks both profiles. Changing an alias or rotating the link cannot reset the allowance. Nicknames are display labels, never identity credentials. A host quantity reduction removes the newest guest servings first. Replacements belong to the host. Contributions last until the cart is cleared or purchased. Links stop working on expiry, revocation, emptying the cart, restaurant change or successful checkout.

### First client smoke test

Use the README token profile. Run `get_menu({"restaurant_id":"R001"})`, then `add_to_cart({"dish_id":"D0010"})` and verify the allergen error with an empty cart. Add `D0001` at ₹343, preview with `{}`, display the quote and wait for approval. Pass the returned ID to `place_order`, track the returned order and try replaying the same confirmation. Verify one order exists. Never paste live IDs into the public report.
