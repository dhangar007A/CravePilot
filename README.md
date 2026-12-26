# CravePilot · Twiggy and Genie

**[Open Genie](https://cravepilot-genie-1ib8.onrender.com/) · [Connect an MCP client](#connect-an-mcp-client) · [Run locally](#run-locally) · [Evaluation results](#evaluation-results) · [Architecture](ARCHITECTURE.md) · [Walkthrough](docs/WALKTHROUGH.md)**

> “Order something spicy under ₹300 in 30 minutes. No peanuts. I’m vegetarian.”

Genie turns that request into a reviewable cart. You can change quantities, invite a friend or decline before checkout. Other assistants can do the same through Twiggy’s authenticated MCP server.

[![Genie’s desktop home screen with four meal shortcuts, chat, live cart and saved preferences](docs/genie-desktop.png)](https://cravepilot-genie-1ib8.onrender.com/)

**6 cities · 120 restaurants · 3,000 dishes · 8 MCP tools**

The [live demo](https://cravepilot-genie-1ib8.onrender.com/) uses a rules-based controller and real MCP calls. Orders and deliveries are simulated. No model key is required. The free service may take a moment to wake up. [Check readiness](https://cravepilot-genie-1ib8.onrender.com/health).

## Try an order

<table>
<tr>
<td width="52%" valign="top">

### Start as a guest

1. Open Genie in a fresh browser session. The default guest is vegetarian and based in Bengaluru.
2. Paste the request above. Expand **tool calls** to see the menu search and cart update.
3. Ask **“Make it two”**. Two ₹272 servings exceed the limit. Review the cart to see that it still contains one serving.
4. Choose **No thanks** to stop, or confirm a simulated order and watch delivery updates in chat.

</td>
<td valign="top">

### Check the preview

<img src="docs/genie-approval.png" width="290" alt="Mobile preview for one Mysore Masala Dosa at ₹272 with a 19-minute ETA, vegetarian diet and peanut exclusion">

</td>
</tr>
</table>

The preview distinguishes the current order’s limits from saved defaults. “Under ₹300” means ₹299 or less. Allergen checks rely on the supplied menu labels. Use fictional addresses and test credentials.

**[Mobile home screen](docs/genie-mobile.png) · [More walkthrough scenarios](docs/RELEASE.md#your-review-before-submission) · [Browser tests](apps/web/test/genie.spec.mjs)**

<details>
<summary>Personal picks, Hinglish and voice input</summary>

Choose the meal shortcut or ask “What should I eat right now?” or “Kya khaun under ₹350?” Genie checks the current menu for a compatible choice. Breakfast starts at 06:00 India time, lunch at 11:00, snacks at 16:00, dinner at 19:00 and late night at 23:00. An explicit request such as “Suggest breakfast” overrides the clock.

After a simulated delivery, try **My usual** or **Orders → Last delivery**. Genie looks for one eligible dish from completed orders. It ignores cancelled orders, checks today's price, and asks before adding anything. **Add this** opens a fresh preview requiring separate approval. If there is no suitable history, Genie asks what to try next. These shortcuts work without an AI key.

The microphone fills the text box for review. The speaker reads replies aloud. Support varies by browser and speech services may send audio to their provider. Typed Hinglish commands include “do kar do”, “haan” and “nahi”. [Image provenance and prompt](docs/ASSETS.md).

</details>

<details>
<summary>Share a group cart</summary>

1. Open Genie and choose **Edit preferences** in the cart. For a Bengaluru demo, set the budget to ₹1,500 and ask for “Order idli from Chaat Hub 1”.
2. Choose **Invite friends → Create group link** in the nonempty cart. Send the link privately or open it in a separate browser profile.
3. A friend checks their preferences and adds a dish. The host's cart refreshes every four seconds while sharing. Any old approval becomes invalid.
4. The host can stop sharing, edit quantities and **Review order** before confirming. Checkout closes the link.

Anyone with the link can add eligible items for 30 minutes. The link never grants checkout. Only the host sees the full basket and delivery address. Each contributor's filters apply to their own additions, so check labels before sharing food. See the [group contract](docs/CONTRACT.md).

</details>

## Live ordering features

- **Delivery** — The five-stage timeline uses server events. Reload to recover receipts, or choose **Refresh status** while tracking. Cancellation closes when preparation begins.
- **Weather pick** — [Open-Meteo](https://open-meteo.com/) receives fixed city-centre coordinates. Readings stay cached for 15 minutes. No address or transcript goes to the weather service. During the 25 December check, weather worked locally. On Render, Open-Meteo rate-limited Delhi and Mumbai (HTTP 429). Genie labelled the fallback and suggested a meal for the time of day. Another request can check again after one minute.
- **Group spending** — Invite friends, let them add a nickname and see individual subtotals in the host cart. A budget bar shows how much the group has used. The guest’s own allowance applies across their additions.
- **Voice** — Choose EN or हिं for English or Hindi recognition on supported browsers. Review the transcript before sending. Speech synthesis reads Genie’s English replies. Hindi ordering covers common dishes and exclusions, with limited vocabulary.
- **Order memory** — Open **Orders** after a delivery to review recent tastes or reset personalization without deleting receipts. Say “skip the first one” to hide a recommendation in the current comparison.

## Compare meals or order several dishes

![Genie comparing three lunch options by price, speed and dietary labels](docs/genie-choices.png)

- Ask **“Suggest lunch under ₹400, no peanuts”**. Compare up to three eligible dishes by total price, rating, ETA, spice and declared allergens. Try **“Add the second one”** or **“Dusra wala add karo”**. The selected dish still needs a preview and approval.
- With an empty Bengaluru cart and a ₹1,800 profile budget, try **“Mujhe do plate masala dosa aur ek idly 1500 ke andar”**. Genie looks for one restaurant that can serve the whole list. Try **“Change the idli to two”**, then **“Isme se idli hata do”**.
- Try **“Show me idli and masala dosa”** to see a combined quote without editing the cart. **Add this** adds both dishes. For a direct order, use **“Order”** instead. Requests support up to six named dishes. Unavailable combinations and totals above the cap leave the cart intact.

See the [three-phase roadmap](docs/ROADMAP.md) for the implementation backlog, safety checks and release plan.

## How checkout works

Genie uses the same MCP endpoint as an external assistant. The Node service checks the authenticated user’s profile and cart in PostgreSQL. The server enforces the purchase rules even when an optional model proposes a search.

| Stage | MCP tools | What the server checks |
| --- | --- | --- |
| Find food | `search_restaurants`, `get_menu` | City, opening status, diet, allergens, price, rating and ETA |
| Edit | `add_to_cart`, `view_cart` | Owner, restaurant, cart revision and total across all servings |
| Approve | `preview_order`, `place_order` | A single-use confirmation tied to the owner and quote expires after five minutes. Edits invalidate it. Above ₹2,000, a second approval is required. |
| Follow up | `track_order`, `cancel_order` | Order ownership and current delivery stage |

Orders are simulated. The status changes every 15 seconds, with cancellation allowed through ACCEPTED. Delivery ETA is calculated separately from the simulated clock. Ingredients and allergens are based on catalogue labels only.

[API contract](docs/CONTRACT.md) · [Commerce code](packages/commerce/src) · [Genie controller](apps/server/src/genie/controller.ts) · [Dataset notes](docs/DATASET.md)

## Connect an MCP client

1. Choose Streamable HTTP and enter `https://cravepilot-genie-1ib8.onrender.com/mcp`.
2. Request a fresh test identity using the PowerShell snippet below.
3. Set `Authorization: Bearer <token>` in your client. Keep the returned token private. Opening the endpoint in a normal browser without authentication returns HTTP 401.

```powershell
$base = 'https://cravepilot-genie-1ib8.onrender.com'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
```

The token lasts 24 hours. Each request creates a separate user. In MCP Inspector, list the tools and try `get_menu` with `{"restaurant_id":"R001"}`. For the full checkout sequence, follow the [client smoke test](docs/CONTRACT.md#first-client-smoke-test).

To look up a complete meal, call `search_restaurants` with `{"dish_queries":["idli","masala dosa"]}`. Each result includes one compatible match per term at the same venue. Pass the first ID as `dish_id` and the remaining IDs and quantities in `additional_items` to `add_to_cart`. Include the current `expected_revision`. Every line is checked in one transaction. See the [combined order contract](docs/CONTRACT.md#multiple-dishes-and-ranked-choices).

<details>
<summary>Local MCP Inspector and REST examples</summary>

### Test token and MCP connection

Run in a second PowerShell terminal. Every request creates an independent test user. The token expires after 24 hours.

```powershell
$base = 'http://127.0.0.1:3000'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
```

The response is `{"token":"..."}`. In MCP Inspector use Streamable HTTP through its proxy, connect to `http://127.0.0.1:3000/mcp` and set the `Authorization` header to `Bearer <token>` using the value of `$session.token`. Keep the credential private. List tools, call `get_menu` with `{"restaurant_id":"R001"}` and verify `D0010` cannot enter this user's cart. See [checkout examples](docs/CONTRACT.md) for the successful path.

### Try the same search over REST

```powershell
$headers = @{ Authorization = "Bearer $($session.token)" }
$filters = '{"max_price":299,"max_eta_minutes":30,"min_spice":4}'
$result = Invoke-RestMethod -Method Post -Uri "$base/api/commerce/search_restaurants" -Headers $headers -ContentType 'application/json' -Body $filters
$result.restaurants.dishes | Select-Object id,name,price,eta_minutes
```

All eight operations accept JSON at `POST /api/commerce/<tool_name>`. Browser accounts use `POST /api/signup` with email, password (10–256 characters) and a profile containing city, diet, allergens, budget, address, lat and lng. Use `POST /api/login` with email and password, `GET /api/profile`, `PUT /api/profile` with the complete profile, and `POST /api/logout`. Login and signup issue an HttpOnly session cookie. MCP always requires a bearer token.

</details>

## Plan a meal with Genie

- Try **Plan for two** or “Plan a meal for 4 under ₹1200”. Genie compares two-dish splits at one restaurant for 2–12 servings. It checks the current profile only. Ask guests about their restrictions before committing. Select **Add this** to review both lines together.
- **Compare cuisines** shows low-price options across distinct cuisines. Try “skip the first”, then look in order history to reset recommendation memory. Rejections affect general suggestions when alternatives exist.
- Use **Ctrl/Command + K** to focus chat and **Alt + J** to switch themes. The theme button saves the choice in this browser.
- Try “Mujhe do plate idlee 500 ke andar”. Voice entry still requires review. Browser recognition varies by device.

Run `npm run eval:supplemental` after building with prepared data and an isolated TEST_DATABASE_URL ending in `_test`. See [160 supplemental checks](evals/SUPPLEMENTAL.md) for the synthetic safety matrix and logical restore rehearsal.

## Evaluation results

[26 December local verification](evals/phase2-local-dec26.json) retained 34/40 successes with zero detected violations, 4.35 calls per case, 314.15 ms mean and 583 ms p95 on loopback. All 11 Chrome scenarios passed with the simulator enabled.

[Open the evaluation dashboard](evals/DASHBOARD.md) for category results, missed case IDs and latency percentiles. With the original data prepared, run `node evals/dashboard.mjs` to reproduce it. To compare another run, supply its sanitized JSON path as the first argument.

The [26 December public run](evals/release-dec26.json) tested all 40 supplied cases on [release b9f238b](https://github.com/dhangar007A/CravePilot/actions/runs/51906248346) with model calls disabled. No duplicate receipts were observed. MCP Inspector discovered all eight tools with both schemas. The separate SDK suite verified replay rejection, concurrent checkout, stale approvals, isolation and SSE reconnect.

| Task success | Detected violations | Mean tool calls | Mean latency | p95 latency | Model fees |
| --- | --- | --- | --- | --- | --- |
| 34/40 (85%) | 0 | 4.35 | 1.46 s | 2.43 s | ₹0 |

**Six unmet cases** — Pune lacks paneer biryani for intent 5. The venue in intent 6 is absent. Delhi and Pune have no matching chicken biryani for 15 and 29. Mumbai and Hyderabad lack dessert venues for 20 and 34. All six remain in the denominator.

Run `npm run eval` against the running app for all 40 cases or `npm run eval -- 1 5 6` for a subset. Each run creates fresh simulated users and orders. The [runner](evals/run.mjs) sends original requests through chat, records tool calls, checks observed carts against the catalogue, approves eligible previews in separate turns and reads receipts independently. Reports go to `evals/runs/`. Run `npm run test:e2e` with Chrome installed for the browser tests.

The local runs used HTTP and the public runs used HTTPS to Singapore. All used PostgreSQL 17 and actual MCP tools. Timing sums streamed turns per case and excludes token creation, observer reads and user think time. Requests time out after 30 seconds without retries. Cost excludes local compute and infrastructure. Each run had 40 cases and 13 distinct request texts. The checks cover observed carts and receipts and cannot verify every natural-language claim.

<details>
<summary>Compare every recorded run, including failures and model costs</summary>

| Run | Task success | Constraint violations | Mean tool calls | Mean and p95 latency | Cost |
| --- | --- | --- | --- | --- | --- |
| Local rules, 23 Dec 2026, [7f427a6](evals/baseline.json) | 34/40 (85%) | 0 detected | 4.35 | 86.75 ms / 155 ms | ₹0 model cost |
| Local rules, 24 Dec 2026, [6023504](evals/rules-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 341.98 ms / 678 ms | ₹0 model cost |
| Rules with local Qwen fallback, 24 Dec 2026, [c5d2e8f](evals/qwen-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 150.18 ms / 298 ms | ₹0 API fees |
| Public Render, rules only, 24 Dec 2026, [2b9404a](evals/render-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 2,241.18 ms / 5,918 ms | ₹0 API fees |
| GPT-4.1 mini, [first local run](evals/openai-first.json) | 22/40 (55%) | 0 detected | 2.55 | 1,493.22 ms / 3,049 ms | $0.0057684 |
| GPT-4.1 mini, [revised local run](evals/openai-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 1,347.15 ms / 2,874 ms | $0.0062948 |
| Render group release, [concurrent checks](evals/group-concurrent.json) | 33/40 | 0 detected | 4.15 | 1,742.78 ms / 3,286 ms | Unknown |
| Render group release, [isolated rerun](evals/group-isolated.json) | 34/40 | 0 detected | 4.35 | 1,272.13 ms / 2,053 ms | ₹0 API fees |
| Render recommendations, 24 Dec 2026, [4542dc5](evals/recommendations-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 1,372.58 ms / 2,279 ms | ₹0 API fees |
| Render safety release, 24 Dec 2026, [1cc198b](evals/safety-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 1,428.78 ms / 2,434 ms | ₹0 API fees |
| Render checkout release, 24 Dec 2026, [8140101](evals/checkout-dec24.json) | 34/40 (85%) | 0 detected | 4.35 | 1,328.53 ms / 2,178 ms | ₹0 API fees |
| Render Phase 1, 25 Dec 2026, [aa03cf5](evals/phase1-dec25.json) | 34/40 (85%) | 0 detected | 4.35 | 1,701.28 ms / 3,217 ms | ₹0 API fees |
| Render Phase 2, 25 Dec 2026, [95c1434](evals/phase2-dec25.json) | 34/40 (85%) | 0 detected | 4.35 | 1,789.97 ms / 3,142 ms | ₹0 API fees |
| Render release, 26 Dec 2026, [b9f238b](evals/release-dec26.json) | 34/40 (85%) | 0 detected | 4.35 | 1,458.30 ms / 2,432 ms | ₹0 API fees |

[Build 1cc198b](https://github.com/dhangar007A/CravePilot/actions/runs/51588938961) passed CI. Run `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --safety` to repeat the extended checks with synthetic accounts. This adds six identities and one cancelled simulated order to the standard test. The live test checked that all eight affected menus omit descriptions, reviewed the actual cart after chat, rejected a stale quote and verified that two simultaneous placement requests produced one success and one rejection.

[Build 4542dc5](https://github.com/dhangar007A/CravePilot/actions/runs/51586990865) passed CI and all five public Chrome scenarios. Add `--delivery` to the public smoke command to exercise simulated delivery, history isolation and later allergy changes. The [release checklist](docs/RELEASE.md) covers database expiry and walkthrough preparation.

Both group release runs used `a10df30` on 24 December 2026. Case 2 returned a run error during concurrent Chrome and MCP testing. The cause is unknown. It passed in the isolated rerun. Neither run recorded any model calls. All four public Chrome flows passed, including the two-person group checkout, and the [CI build](https://github.com/dhangar007A/CravePilot/actions/runs/51584812945) passed.

The first public browser run timed out on two five-second assertions. With a 15-second remote assertion timeout, all three tests passed, including mobile edits, login and live order updates. Local assertions retain the original timeout.

**Model coverage** — Qwen handled only intent 4 in the fallback run. The OpenAI rerun made 28 requests, including 27 search proposals and one clarification. The remaining 12 cases took deterministic paths. The two OpenAI runs used local builds based on `d9186a3` on 24 December 2026. The initial run often suggested a dish where the user wanted a preview. The revised instructions distinguish browsing from meal requests, and the controller separates dietary descriptions from literal menu searches. The revised run used 10,709 input and 1,257 output tokens, averaging $0.00015737 per case. Timing varies with machine and network load.

**Extra chat checks** — With a fresh profile, try “Order idli under ₹500, max ₹450 within 60 minutes, under 50 minutes. Peanut and dairy free.” The preview must respect both exclusions, ₹450 and 49 minutes. “Order idli. Allergies: sesame and dairy” stops because the dataset does not label sesame. These scenarios run separately in `npm run test:integration`. Always verify the listed allergens and saved profile. The demo cannot verify cross-contact or ingredients missing from the dataset.

**What changed after the first run** — Intent 6 initially produced a generic refusal. Genie now finds a compatible alternative and waits for “add this” before changing the cart. A missing venue still cannot test an injected description, so the case remains unverified. Separate tests cover eight affected venues, high-value approvals and stale consent.

</details>

<details>
<summary>Reproduce the public evaluation and browser checks</summary>

To reproduce the public run from the tested release in PowerShell, use a prepared dataset and run these commands.

```powershell
$env:EVAL_URL = 'https://cravepilot-genie-1ib8.onrender.com'
$env:EVAL_BUILD = 'b9f238b'
node evals/run.mjs
$env:TEST_URL = $env:EVAL_URL
npm run test:e2e -- --timeout=60000
```

CI runs with `EVAL_COMPARE_BASELINE=1`. Every originally passing intent must still pass, and any observed violation, provider error or timeout fails the run. The scenario tests also check a multi-allergen list, a stricter budget carried through a clarification, exact venue and dish matching, negative commands and an invalid model proposal.

</details>

## Run locally

### Install and test

Use Node.js 22.12 or newer and npm. These checks require no provider credentials, database or challenge archive.

```sh
npm ci
npm run typecheck
npm test
```

The unit suite covers input validation, dietary restrictions, cumulative constraints and the [checkout policy](packages/commerce/src/checkout.ts). The [integration suite](apps/server/test/integration.test.ts) below uses a real PostgreSQL instance and HTTP sockets.

### Prepare the challenge data

Use Python 3.10+ with the standard library. Place the [original challenge ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) in the repository root with its original name.

```powershell
python scripts/prepare_data.py
python scripts/prepare_data.py --check
```

The first command verifies the archive and stages the three JSON files in `data/twiggy_genie_v1/`. It preserves existing files and stops on differences. The second verifies the staged bytes. Both commands accept a path to the archive as a positional argument. The data stays local. Seeding PostgreSQL is a separate implementation step.

### Prepare PostgreSQL and start the API

On Windows x64, run the following from the repository root. The helper downloads the PostgreSQL 17 binaries on first use, initializes an isolated cluster in `.local`, generates an ignored `.env` and creates a separate test database. It listens only on `127.0.0.1:55432`. Re-run it to restart the same cluster.

```powershell
.\scripts\postgres-local.ps1
```

On other platforms or with an existing PostgreSQL server, copy `.env.example` to `.env` and supply your own PostgreSQL connection strings. Use separate databases. The test database name must end with `_test` and the test user needs permission to create schemas there. The suite creates a fresh schema per run and removes only that schema.

```sh
npm run db:migrate
npm run db:seed
npm run test:integration
npm run dev
```

The seed imports the restaurant and dish JSON in one transaction. Repeating it restores the source catalogue and leaves users, carts and order history intact. Check [API readiness](http://127.0.0.1:3000/health). For a compiled build use `npm start`. The default host is loopback. Stop a foreground server with Ctrl+C, then use `.\scripts\postgres-local.ps1 stop` for the Windows cluster.

### Try Genie

The cart and active preview show the current order’s limits separately from saved preferences. Try “Something spicy under ₹300 within 30 minutes, no peanuts”. Look for **Up to ₹299**, **Within 30 min** and **Excludes peanut**. Open the trace to inspect tool names. On a phone the cart button above the message box shows the current total. To leave the cart intact without placing an order, choose **No thanks**.

Open [Genie](http://127.0.0.1:3000/) in Chrome. The first visit creates a guest session for a Bengaluru vegetarian with a ₹500 budget. Edit preferences before ordering. Guest carts and account carts are separate. Adjust the map coordinates when changing the delivery address.

1. Ask “Something spicy under ₹300 in 30 minutes, no peanuts”. Expand the tool trace.
2. Say “make it two”. The cap applies to the entire cart. If an edit fails, select **Review order** for a fresh preview.
3. Choose **Place order** or type “yes” in a separate turn. Watch status updates in chat and cancel before preparation starts.
4. To test extra approval, start with an empty Pune cart, set a ₹10,000 budget and request “Order 10 kadai paneer from Masala Kitchen 17”. Choose **Confirm total** once, refresh at **Step 2 of 2** and choose **No thanks**. Check order history to verify no purchase was made.

<details>
<summary>Optional OpenAI and local Qwen setup, usage limits and costs</summary>

**Optional GPT-4.1 mini** — Run the database migrations before starting a new build. Configure `GENIE_MODEL=gpt-4.1-mini`, `GENIE_CHAT_URL=https://api.openai.com/v1/chat/completions` and `GENIE_API_KEY` only in the ignored server `.env`. Restart the Node server. Use synthetic requests. The default `GENIE_ROUTING=unmatched` keeps recognized requests local. Unrecognized text can go to OpenAI and incur charges. The two paid evaluation scripts explicitly select `full` routing.

The model can select a search, cart lookup, tracking or clarification. Diet, allergens, budget, ownership, edits and approvals remain enforced in code. An inferred dish needs “add this” before checkout. The public deployment has no OpenAI key.

**Cost controls** — PostgreSQL limits each user to 10 attempts per India calendar day by default. `GENIE_USER_DAILY_CALLS` adjusts this. All identities share daily and cumulative ceilings, including newly minted test users. Production defaults to zero cents unless both `GENIE_DAILY_CENTS` and `GENIE_TOTAL_CENTS` are set. Local defaults and maximums are 10 and 50 US cents respectively. `GENIE_MAX_CALLS` is an optional extra process limit. Each call reserves $0.003 before sending. The app replaces this reservation with estimated cost when token counts arrive. Missing usage keeps the reservation. These limits cover the current database and supported adapter, excluding earlier runs and any other use of the same key. They are estimates based on the documented rate, not provider billing guarantees. When funds are unavailable, known requests can use the local catalogue and ambiguous requests ask a question. No automatic paid retries.

**Optional local Qwen** — Use the loopback setup below for an offline search fallback.

For Windows x64, run `powershell -ExecutionPolicy Bypass -File scripts/model-local.ps1 start`. The script downloads a pinned llama.cpp CPU build and Qwen3 0.6B Q8 weights into ignored `.local` storage, verifies SHA-256 and starts on loopback. Rerun to resume an interrupted transfer. Set `GENIE_CHAT_URL=http://127.0.0.1:18083/v1/chat/completions` and `GENIE_MODEL=genie-qwen` in `.env` with a blank `GENIE_API_KEY`, then restart the app. Use `stop` to stop the model. This loopback endpoint works only on the same machine as the app.

Run `node evals/local-model.mjs` against the model-enabled local app to test real inference. The five supplemental cases passed on 24 December. “I would like a dosai”, “मेरे लिए इडली” and “मुझे मसाला डोसा चाहिए” each reached a suggestion, an explicit add, a preview, approval, simulated placement and cancellation. The two remaining requests, “something nice” and “I want a pizza”, produced a clarification with an empty cart. Hindi support covers selected dish names. Complex constraints work best in English.

For a paid evaluation, build and seed locally and run `$env:ALLOW_PAID_EVAL='yes'` followed by `node --env-file=.env evals/openai.mjs` in PowerShell. This starts a temporary local server with a ceiling of 35 OpenAI calls and runs the 40 sample requests through chat and MCP. No public endpoint is used. [GPT-4.1 mini pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini) on 24 December 2026 was $0.40 per million input tokens and $1.60 per million output tokens. Estimates use reported tokens without cache discounts.

Run `node --env-file=.env evals/openai-dialogue.mjs` with the same paid opt-in for the supplemental conversation. It exercises recommendation, explicit addition, quantity changes, cart lookup, rejection of stale approval, fresh confirmation, tracking and cancellation. The first attempt exposed a spelling mismatch between “dosai” and the menu. After normalization the conversation passed with three OpenAI calls. These supplemental results are excluded from the 40-case score.

</details>

## Deploy on Render

[Deploy the Blueprint](https://render.com/deploy?repo=https://github.com/dhangar007A/CravePilot) from `main`. Review both plans before applying. Use only a **Free** web service and **Free** PostgreSQL in Singapore. Stop if Render offers a paid plan or requires an upgrade. [render.yaml](render.yaml) keeps PostgreSQL private, links its connection string, and disables automatic redeploys. The build verifies the challenge archive. Startup runs migrations, idempotent seed and the simulator. No model key is required.

Run `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com` from a built checkout to repeat the public test. This creates three temporary identities and places and cancels two simulated orders. Keep the assigned origin or configure `APP_ORIGIN` for your custom domain.

[Render free limits](https://render.com/docs/free) include idle spin-down after 15 minutes and database expiry after 30 days. Open the demo before judging and check `/health`. Use synthetic addresses and test credentials only. This service exposes a public evaluation route and stores chat history.

[Build plan and scorecard](docs/BUILD_PLAN.md) · [Agent assignments](AGENTS.md) · [Architecture](ARCHITECTURE.md) · [Contract](docs/CONTRACT.md) · [Dataset](docs/DATASET.md) · [Release checklist](docs/RELEASE.md)
