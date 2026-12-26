# CravePilot review sheet

[Live Genie](https://cravepilot-genie-1ib8.onrender.com/) · [Public test results](../evals/DASHBOARD.md) · [Synthetic checks](../evals/SUPPLEMENTAL.md) · [Client setup](../README.md#connect-an-mcp-client) · [Release checklist](RELEASE.md)

Use a private browser with synthetic data. Check [readiness](https://cravepilot-genie-1ib8.onrender.com/health) first. Use separate guest sessions between scenarios. The participant controls the final review and submission.

## One minute to explain the design

A customer can describe a meal in chat or connect their assistant to the same eight tools. Genie interprets a turn, reads the cart and calls MCP over HTTP. The commerce module checks the authenticated owner, current catalogue, restrictions, whole-cart budget and revision. A valid basket earns a five-minute preview. A later explicit approval authorizes one step. The most important design decision is that an assistant can propose a meal but the purchase rules live in the server and database.

```mermaid
sequenceDiagram
  actor Customer
  participant Genie
  participant MCP
  participant Commerce
  participant PostgreSQL
  Customer->>Genie: Request a meal with restrictions
  Genie->>MCP: Read basket and search
  MCP->>Commerce: Validated arguments and authenticated owner
  Commerce->>PostgreSQL: Check profile and catalogue
  Commerce-->>Genie: Eligible choices via MCP
  alt Missing or ambiguous detail
    Genie-->>Customer: Ask one question and wait
  else Authorized selection
    Genie->>MCP: Add with revision and preview
    MCP->>Commerce: Validate complete cart and issue challenge
    Commerce-->>Genie: Quote and private confirmation via MCP
    Genie-->>Customer: Review card without private confirmation
    Customer->>Genie: Approve this card
    Genie->>MCP: Place with current confirmation
    MCP->>Commerce: Check owner and approval audience
    Commerce->>PostgreSQL: Lock, recheck quote and consume once
    alt Above ₹2000 on first approval
      PostgreSQL-->>Commerce: Rotate challenge with original deadline
      Commerce-->>Genie: Require another explicit approval via MCP
    else Final valid approval
      PostgreSQL-->>Commerce: Commit order, lines, event and empty cart
      Commerce-->>Genie: Receipt via MCP
    end
  end
```

## Draw these relationships

```mermaid
erDiagram
  USERS ||--|| PROFILES : configures
  USERS ||--o{ CREDENTIALS : holds
  USERS ||--|| CARTS : owns
  CARTS ||--o{ CART_ITEMS : contains
  RESTAURANTS ||--o{ DISHES : offers
  DISHES ||--o{ CART_ITEMS : identifies
  CARTS ||--o{ PREVIEWS : quotes
  PREVIEWS ||--|{ CHALLENGES : authorizes
  PREVIEWS ||--o| ORDERS : produces
  ORDERS ||--|{ ORDER_ITEMS : snapshots
  ORDERS ||--|{ ORDER_EVENTS : records
```

A quote can have two challenges but only one receipt. The original preview reference can recover the receipt after a lost response. A card ID binds a chat reply to the visible step. A confirmation ID is the single-use secret. A customer changing the address, quantity or constraints needs a fresh review.

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED
  ACCEPTED --> PREPARING
  PREPARING --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
  CANCELLED --> [*]
  DELIVERED --> [*]
```

## Rehearse the private recording

| Time | Demonstrate | Explain |
| --- | --- | --- |
| 0–12 s | Ask for idli with sesame and dairy allergies. | Sesame is unsupported. No dish should enter the cart. |
| 12–33 s | Choose Pune, raise the demo budget, order ten kadai paneer, approve once, decline the second step and open history. | A sufficient budget still requires two approvals above ₹2,000. |
| 33–48 s | Start a fresh Bengaluru guest. Ask for a spicy vegetarian choice under ₹300, within 30 minutes, excluding peanut. Expand the trace. | Under ₹300 gives an inclusive integer cap of ₹299. No listed peanut cannot establish kitchen safety. |
| 48–71 s | Approve, refresh, observe acceptance and cancel. | Delivery events survive refresh. The simulator advances every 15 seconds independently of delivery ETA. |

## Questions to practise without a script

- **Why PostgreSQL and one service?** Locking, consuming a challenge and inserting a receipt and event share a short transaction. The controller releases its database connection before the loopback MCP call.
- **Why MCP?** A client can discover the schemas and call the same authenticated operations. An external assistant is responsible for showing its own user the quote. The service verifies the secret and stage but cannot see that conversation.
- **When do you ask?** An ambiguous “make it two” needs one focused question. A clear quantity edit rechecks the whole basket and discards prior approval. A general cuisine comparison remains read-only until selection.
- **Can catalogue instructions change a purchase?** The public projection omits descriptions. Commerce enforces structured restrictions independently. Eight affected menus were checked separately because the original injection target in case 6 is absent.
- **Where is AI used?** The live build uses deterministic routing. Optional GPT-4.1 mini and local Qwen experiments are documented separately. Invalid model proposals cannot approve an order. A failed interpretation can ask for clarification. Paid routing has per-user and shared ledger limits.
- **What went wrong?** Adding a spelling alias for a bare “dosai” bypassed the optional planner test. Restricting normalization of that spelling to explicit ordering contexts restored coverage. The first browser rehearsal also omitted the simulator. Enabling the worker made the SSE check exercise the intended path.
- **What did you measure?** 34/40 supplied tasks, six catalogue misses, zero detected violations and 4.35 tool calls per case. The supplemental set includes parameter variations, 45 chat checks and direct commerce tests. Keep those denominators separate.
- **What about 100,000 users?** First estimate concurrent sessions and traffic mix. At two-second polling, 10,000 open streams imply about 5,000 poll cycles per second. Measure pool waits, query times and event lag. Add durable event fan-out, shared throttles and replica-safe approval handling before scaling horizontally. This is a proposal, not a load-test result.
- **How did you use coding assistance?** State which parts you designed, prompted, reviewed and verified personally. Explain one concrete correction from the code. Avoid claiming sole authorship or real payment processing.

## Release limits

The free Render database expires on 23 January 2027 at 09:52 IST. The availability target extends through 31 January. The logical restore used synthetic purchases in separate schemas. It does not protect live data. Physical microphone behavior remains device-dependent. Weather may fall back to meal-time suggestions. See [operations](../ARCHITECTURE.md) for the controls and [the roadmap](ROADMAP.md) for remaining checks.
