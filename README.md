# CravePilot · Twiggy and Genie

**[Open Genie](https://cravepilot-genie-1ib8.onrender.com/) · [Watch demo](https://drive.google.com/file/d/1DrFpK2a0dmze8Wj3HmXrRL_Iwp4RvR0K/view?usp=sharing) · [Connect an MCP client](#connect-an-mcp-client) · [Evaluation results](#evaluation-results) · [Run locally](#run-locally) · [Walkthrough](docs/WALKTHROUGH.md)**

> Something spicy under ₹300 within 30 minutes, no peanuts.

CravePilot turns a food request into a cart you can inspect, edit and approve. **Genie** is the chat interface. **Twiggy** serves 3,000 dishes from 120 restaurants in six Indian cities. Genie and external assistants use the same eight authenticated MCP tools.

[![Genie on desktop with meal planning, cuisine comparison, saved preferences and the live cart](docs/genie-desktop-dec26.png)](https://cravepilot-genie-1ib8.onrender.com/)

The public demo uses rules-based routing and real MCP calls. Orders and deliveries are simulated. No payment or model key is required. Use fictional details because the service stores chat history. If the free host is waking up, [check readiness](https://cravepilot-genie-1ib8.onrender.com/health).

**[26 December release](https://github.com/dhangar007A/CravePilot/actions/runs/51906248346)** · [34/40 supplied tasks](evals/DASHBOARD.md) · [160/160 supplemental checks](evals/SUPPLEMENTAL.md) · [11 public browser scenarios](docs/RELEASE.md#26-december-release-evidence)

## Test access and feature status

| What to check | How to try it |
| --- | --- |
| Guest checkout | Open [Genie](https://cravepilot-genie-1ib8.onrender.com/) in a private window. A fresh guest can place a simulated order without a shared password. |
| Account login | Choose **Sign in → New here? Create an account**. Use a fictional email and a unique test password. Sign out and sign back in with those credentials. |
| External assistants | [Create a fresh test user](#get-a-test-token) with `POST /api/eval/token`. Send the returned bearer token to `/mcp` for all eight tools. |
| Local setup | Follow [Run locally](#run-locally) with [`.env.example`](.env.example). Keep credentials in your untracked `.env`. |

**Live** — Catalogue search, multi-turn edits, checkout approvals, tracking, cancellation, group links and order history. See [checkout checks](#how-checkout-works) and [evaluation results](#evaluation-results) for coverage and failures.

**Demo limits** — The catalogue is fixed. Delivery is simulated. Voice support depends on the browser, and weather suggestions fall back to time of day when the provider is unavailable.

## AI usage log

| Area | How AI was used |
| --- | --- |
| Development | OpenAI Codex helped plan the architecture, write and debug application code, develop tests, run deployment checks and draft documentation. The [build plan](docs/BUILD_PLAN.md) records the checks and fixes. |
| Agent experiments | Local experiments compared rules with Qwen and GPT-4.1 mini. The [first GPT run](evals/openai-first.json) completed 22/40 tasks and the [revised run](evals/openai-dec24.json) completed 34/40. The [public run](evals/release-dec26.json) used rules and MCP with model calls disabled. Commerce code enforces restrictions and validates approvals in every mode. |
| Visuals and narration | AI generated the [illustrative menu images](docs/ASSETS.md) and the English narration for the [demo video](https://drive.google.com/file/d/1DrFpK2a0dmze8Wj3HmXrRL_Iwp4RvR0K/view?usp=sharing). Dish details come from the supplied catalogue. |

## Try an order

<table>
<tr>
<td width="60%" valign="top">

### Start as a guest

1. Open Genie in a fresh browser session. The default guest is vegetarian, in Bengaluru, with a ₹500 budget.
2. Paste the request above. Expand **tool calls** to see what Genie searched and added.
3. In the pictured example, the dosa costs ₹272 and arrives in an estimated 19 minutes. **Under ₹300** means a maximum of ₹299.
4. Say **“Make it two”**. Two servings cost ₹544, so Genie keeps one in the cart.
5. Select **Review order** to see a fresh preview. Choose **No thanks** to decline or **Place order** to watch a simulated delivery.

### Test an unsupported allergy

Start a fresh session and try “Order idli. Allergies: sesame and dairy”. Sesame is missing from the catalogue labels, so Genie stops before adding anything. Menu data cannot establish kitchen cross-contact safety.

</td>
<td valign="top">

<img src="docs/genie-preview-dec26.png" width="265" alt="Genie in dark mode showing the ₹272 dosa, 19-minute ETA, peanut exclusion and separate approval buttons">

</td>
</tr>
</table>

## Connect an MCP client

| Setting | Value |
| --- | --- |
| Transport | Streamable HTTP |
| Server URL | `https://cravepilot-genie-1ib8.onrender.com/mcp` |
| Authentication | `Authorization: Bearer <token>` on each request |
| Test identity | `POST /api/eval/token` creates a fresh user and empty cart. The token lasts 24 hours. |

### Get a test token

Run this in PowerShell. The response has the form `{"token":"..."}`. Use the value of `$session.token` in your client's private bearer field. Keep the same token throughout the exercise and out of logs and screenshots.

```powershell
$base = 'https://cravepilot-genie-1ib8.onrender.com'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
```

The profile accepts `veg`, `jain`, `eggetarian` or `nonveg`. The six cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Budgets are in whole rupees.

### Verify the connection in MCP Inspector

Connect with the settings above and list the tools. Expect eight tools with input and output schemas. A normal browser tab lacks the bearer credential and returns HTTP 401.

1. Call `get_menu` with `{"restaurant_id":"R001"}`.
2. Try `add_to_cart` with `{"dish_id":"D0010"}`. This dish lists peanut. Expect `ALLERGEN_CONFLICT` and an empty `view_cart` result.
3. Add `D0001` instead. With the sample profile, expect one ₹343 dosa. Call `preview_order` with `{}` and show the returned quote to the user.
4. Wait for explicit approval. Only then call `place_order` with the private `confirmation_id`. Track the result by `order_id`. Reusing the same confirmation must fail.

An external client controls its own conversation. It must show the review and wait for consent before calling placement. See the [full interface contract](docs/CONTRACT.md) for error handling, request constraints and second approvals.

<details>
<summary>Local Inspector, REST and account endpoints</summary>

After [starting the local server](#run-locally), change `$base` to `http://127.0.0.1:3000` and run the token request again. Connect Inspector to `http://127.0.0.1:3000/mcp`. Tokens belong to the server that issued them.

### Try the same search over REST

```powershell
$headers = @{ Authorization = "Bearer $($session.token)" }
$filters = '{"max_price":299,"max_eta_minutes":30,"min_spice":4}'
$result = Invoke-RestMethod -Method Post -Uri "$base/api/commerce/search_restaurants" -Headers $headers -ContentType 'application/json' -Body $filters
$result.restaurants.dishes | Select-Object id,name,price,eta_minutes
```

All eight operations accept JSON at `POST /api/commerce/<tool_name>`. Browser accounts use `POST /api/signup` with email, password (10–256 characters) and a profile containing city, diet, allergens, budget, address, lat and lng. Use `POST /api/login` with email and password, `GET /api/profile`, `PUT /api/profile` with the complete profile, and `POST /api/logout`. Login and signup issue an HttpOnly session cookie. MCP always requires a bearer token.

</details>

## How checkout works

A single Node.js service hosts React, Express, the official MCP TypeScript SDK and the delivery simulator. PostgreSQL stores profiles, carts, approvals, orders and events. Zod validates requests and results.

| Stage | MCP tools | What the server checks |
| --- | --- | --- |
| Find food | `search_restaurants`, `get_menu` | City, opening status, diet, allergens, price, rating and ETA |
| Edit | `add_to_cart`, `view_cart` | Owner, restaurant, cart revision and total across all servings |
| Approve | `preview_order`, `place_order` | A single-use confirmation tied to the owner and quote expires after five minutes. Edits invalidate it. Above ₹2,000, a second approval is required. |
| Follow up | `track_order`, `cancel_order` | Order ownership and current delivery stage |

- **Before ranking**, commerce filters by the stored profile and request. ETA combines preparation with estimated travel at 20 km/h. A single-restaurant basket uses its slowest item.
- **Before placing**, the server locks the basket, recomputes the quote and checks the owner, revision and five-minute deadline. A change invalidates the previous approval.
- **Above ₹2,000**, the first approval returns `NEEDS_SECOND_CONFIRMATION`. Show the total again and wait for another yes before using the new `approval.confirmation_id`. The original expiry still applies.
- **If the response is lost**, use `track_order` with the saved `preview_ref` to recover the receipt before attempting any further write. A unique database constraint permits at most one order per preview.

[Architecture and trade-offs](ARCHITECTURE.md) · [Checkout policy](packages/commerce/src/checkout.ts) · [MCP adapter](apps/server/src/mcp/adapter.ts) · [Genie controller](apps/server/src/genie/controller.ts) · [Dataset notes](docs/DATASET.md)

## Plan a meal with Genie

- Try **Plan for two** or “Plan a meal for 4 under ₹1200”. Genie compares two-dish splits at one restaurant for 2–12 servings. It checks the current profile only. Ask guests about their restrictions before committing. Select **Add this** to review both lines together.
- **Compare cuisines** shows low-price options across distinct cuisines. Try “skip the first”, then look in order history to reset recommendation memory. Genie prefers other dishes in later general suggestions when alternatives exist.
- Use **Ctrl/Command + K** to focus chat and **Alt + J** to switch themes. The theme button saves the choice in this browser.
- Try “Mujhe do plate idlee 500 ke andar”. Voice entry still requires review. Browser recognition varies by device.

## Compare meals or order several dishes

![Genie comparing three lunch options by price, speed and dietary labels](docs/genie-choices.png)

- Ask **“Suggest lunch under ₹400, no peanuts”**. Compare up to three eligible dishes by total price, rating, ETA, spice and declared allergens. Try **“Add the second one”** or **“Dusra wala add karo”**. The selected dish still needs a preview and approval.
- With an empty Bengaluru cart and a ₹1,800 profile budget, try **“Mujhe do plate masala dosa aur ek idly 1500 ke andar”**. Genie looks for one restaurant that can serve the whole list. Try **“Change the idli to two”**, then **“Isme se idli hata do”**.
- Try **“Show me idli and masala dosa”** to see a combined quote without editing the cart. **Add this** adds both dishes. For a direct order, use **“Order”** instead. Requests support up to six named dishes. Unavailable combinations and totals above the cap leave the cart intact.

## Live ordering features

- **Tracking** — Orders progress from `PLACED` to `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY` and `DELIVERED` at 15-second intervals. Cancel before preparation starts. The simulator clock is independent of the menu ETA.
- **Weather** — A weather request sends fixed city-centre coordinates to [Open-Meteo](https://open-meteo.com/). Successful readings last 15 minutes. The public host encountered HTTP 429 during testing. Genie labels the fallback and uses meal-time suggestions. Rate limits pause fresh lookups across cities for at least one minute.
- **Memory** — Open **Orders** to see your frequent dishes, cuisine, restaurant, usual ordering hour and skipped picks. Resetting recommendations retains receipts, chat and dietary settings.
- **Voice** — Select English or Hindi recognition on supported browsers. The transcript stays editable. Read-aloud uses English. The automated test uses simulated recognition. Physical microphone behavior remains device-dependent.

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

## Evaluation results

The [26 December public run](evals/release-dec26.json) tested all 40 supplied cases on [release b9f238b](https://github.com/dhangar007A/CravePilot/actions/runs/51906248346) with model calls disabled. No duplicate receipts were observed. MCP Inspector discovered all eight tools with both schemas. The separate SDK suite verified replay rejection, concurrent checkout, stale approvals, isolation and SSE reconnect.

| Task success | Detected violations | Mean tool calls | Mean latency | p95 latency | Model fees |
| --- | --- | --- | --- | --- | --- |
| 34/40 (85%) | 0 | 4.35 | 1.46 s | 2.43 s | ₹0 |

**Six unmet cases** — Pune lacks paneer biryani for intent 5. The venue in intent 6 is absent. Delhi and Pune have no matching chicken biryani for 15 and 29. Mumbai and Hyderabad lack dessert venues for 20 and 34. All six remain in the denominator.

The original suite has 40 cases across 13 distinct request texts. An unmet task can leave the cart safely empty. Zero detected violations describes the observed checks. It does not guarantee correct behavior on unseen prompts.

| Additional evidence | Result |
| --- | --- |
| [Public evaluation dashboard](evals/DASHBOARD.md) | 6/6 clarification checks, zero cases with duplicate receipts |
| [Supplemental matrix](evals/SUPPLEMENTAL.md) | 160 synthetic checks passed, including 45 chat scenarios. The remaining checks use the commerce API. |
| [Local evaluation](evals/phase2-local-dec26.json) | 34/40, 314.15 ms mean and 583 ms p95 on loopback |
| [Automated checks](.github/workflows/checks.yml) | 10 unit tests, 39 integration results including the parent test, 11 Chrome scenarios |
| [Restart rehearsal](evals/restart.mjs) | Old approval rejected, basket retained, one order after a fresh review |

The [runner](evals/run.mjs) creates an isolated identity per case, sends requests through chat and checks the resulting basket and receipt independently. Timings include streamed turns and exclude token creation, observer reads and user think time. The timeout is 30 seconds per request. Cost covers model calls only.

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

Use Node.js 22.12 or newer and npm. These checks require no provider credentials, database or challenge archive. Skip the first two commands if you already have the repository open.

```sh
git clone https://github.com/dhangar007A/CravePilot.git
cd CravePilot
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

### Verify a local checkout

Run the following from a second PowerShell terminal after the server is ready. These commands create synthetic users and simulated orders. Chrome is required for the browser suite. Use a clean environment without model credentials for deterministic runs.

```powershell
$env:EVAL_URL = 'http://127.0.0.1:3000'
$env:TEST_URL = $env:EVAL_URL
$env:EVAL_BUILD = git rev-parse --short HEAD
npm run eval
npm run test:e2e
node scripts/smoke.mjs http://127.0.0.1:3000 --safety
npm run eval:supplemental
node --env-file-if-exists=.env evals/restart.mjs
```

The supplemental and restart scripts use isolated schemas in `TEST_DATABASE_URL`. The runner saves local reports in `evals/runs/`. Run `node evals/dashboard.mjs` to reproduce the published dashboard from the checked-in public report. Passing a different JSON file replaces the dashboard in your working tree.

<details>
<summary>Optional OpenAI and local Qwen setup, usage limits and costs</summary>

**Optional GPT-4.1 mini** — Run the database migrations before starting a new build. Configure `GENIE_MODEL=gpt-4.1-mini`, `GENIE_CHAT_URL=https://api.openai.com/v1/chat/completions` and `GENIE_API_KEY` only in the ignored server `.env`. Restart the Node server. Use synthetic requests. The default `GENIE_ROUTING=unmatched` keeps recognized requests local. Unrecognized text can go to OpenAI and incur charges. The two paid evaluation scripts explicitly select `full` routing.

The model can select a search, cart lookup, tracking or clarification. Diet, allergens, budget, ownership, edits and approvals remain enforced in code. An inferred dish needs “add this” before checkout. The public deployment has paid model routing disabled.

**Cost controls** — PostgreSQL limits each user to 10 attempts per India calendar day by default. `GENIE_USER_DAILY_CALLS` adjusts this. All identities share daily and cumulative ceilings, including newly minted test users. Production defaults to zero cents unless both `GENIE_DAILY_CENTS` and `GENIE_TOTAL_CENTS` are set. Local defaults and maximums are 10 and 50 US cents respectively. `GENIE_MAX_CALLS` is an optional extra process limit. Each call reserves $0.003 before sending. The app replaces this reservation with estimated cost when token counts arrive. Missing usage keeps the reservation. These limits cover the current database and supported adapter, excluding earlier runs and any other use of the same key. They are estimates based on the documented rate, not provider billing guarantees. When funds are unavailable, known requests can use the local catalogue and ambiguous requests ask a question. No automatic paid retries.

**Optional local Qwen** — Use the loopback setup below for an offline search fallback.

For Windows x64, run `powershell -ExecutionPolicy Bypass -File scripts/model-local.ps1 start`. The script downloads a pinned llama.cpp CPU build and Qwen3 0.6B Q8 weights into ignored `.local` storage, verifies SHA-256 and starts on loopback. Rerun to resume an interrupted transfer. Set `GENIE_CHAT_URL=http://127.0.0.1:18083/v1/chat/completions` and `GENIE_MODEL=genie-qwen` in `.env` with a blank `GENIE_API_KEY`, then restart the app. Use `stop` to stop the model. This loopback endpoint works only on the same machine as the app.

Run `node evals/local-model.mjs` against the model-enabled local app to test real inference. The five supplemental cases passed on 24 December. “I would like a dosai”, “मेरे लिए इडली” and “मुझे मसाला डोसा चाहिए” each reached a suggestion, an explicit add, a preview, approval, simulated placement and cancellation. The two remaining requests, “something nice” and “I want a pizza”, produced a clarification with an empty cart. Hindi support covers selected dish names. Complex constraints work best in English.

For a paid evaluation, build and seed locally and run `$env:ALLOW_PAID_EVAL='yes'` followed by `node --env-file=.env evals/openai.mjs` in PowerShell. This starts a temporary local server with a ceiling of 35 OpenAI calls and runs the 40 sample requests through chat and MCP. No public endpoint is used. [GPT-4.1 mini pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini) on 24 December 2026 was $0.40 per million input tokens and $1.60 per million output tokens. Estimates use reported tokens without cache discounts.

Run `node --env-file=.env evals/openai-dialogue.mjs` with the same paid opt-in for the supplemental conversation. It exercises recommendation, explicit addition, quantity changes, cart lookup, rejection of stale approval, fresh confirmation, tracking and cancellation. The first attempt exposed a spelling mismatch between “dosai” and the menu. After normalization the conversation passed with three OpenAI calls. These supplemental results are excluded from the 40-case score.

</details>

## Deploy on Render

[Deploy the Blueprint](https://render.com/deploy?repo=https://github.com/dhangar007A/CravePilot) from `main`. Review both plans before applying. Use only a **Free** web service and **Free** PostgreSQL in Singapore. Stop if Render offers a paid plan or requires an upgrade. [render.yaml](render.yaml) keeps PostgreSQL private, links its connection string, and disables automatic redeploys. The build verifies the challenge archive. Startup runs migrations, idempotent seed and the simulator. No model key is required.


The current free Render database is scheduled to expire on **23 January 2027**. The required availability window runs through 31 January. [Database continuity](docs/RELEASE.md#keep-the-demo-available-through-31-january) remains open. The synthetic restore exercise does not back up live accounts.

[Release checklist](docs/RELEASE.md) · [Roadmap](docs/ROADMAP.md) · [Build log](docs/BUILD_PLAN.md) · [Visual assets](docs/ASSETS.md) · [Contributor instructions](AGENTS.md)
