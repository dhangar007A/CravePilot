# CravePilot · Twiggy and Genie

Twiggy is a six-city food delivery prototype for India AI Open. The goal is to let Genie and third-party assistants use the same authenticated MCP tools to find meals, review a cart and place a simulated order.

**Current status** — The PostgreSQL commerce API, order simulator and all eight authenticated MCP tools run locally. Verified with the official SDK client and MCP Inspector CLI. Genie chat, the browser UI, live intent evaluations and public deployment remain to be built.

**Repository** — [dhangar007A/CravePilot](https://github.com/dhangar007A/CravePilot)

## Start here

[Build plan and scorecard](docs/BUILD_PLAN.md) · [Agent assignments](AGENTS.md) · [Architecture](ARCHITECTURE.md) · [Contract](docs/CONTRACT.md) · [Dataset](docs/DATASET.md) · [Release checklist](docs/RELEASE.md)

### Install and test

Use Node.js 22.12 or newer and npm. These checks require no provider credentials, database or challenge archive.

```sh
npm ci
npm run typecheck
npm test
```

The unit suite covers input validation, dietary restrictions, cumulative constraints and the [checkout policy](packages/commerce/src/checkout.ts). The [integration suite](apps/server/test/integration.test.ts) below uses a real PostgreSQL instance and HTTP sockets.

### Prepare the challenge data

Use Python 3.10+ with the standard library. Place the [original challenge ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) in the repository root with its original name. On this workstation the file is already present.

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

Orders are simulated. The status changes every 15 seconds, with cancellation allowed through ACCEPTED. Delivery ETA is calculated separately from the simulated clock. Ingredients and allergens are based on catalogue labels only.

## Evaluation results

The backend suite covers 10 unit tests and 11 integration scenarios. The live Genie intent evaluation has not run yet.

| Run | Task success | Constraint violations | Mean tool calls | Mean and p95 latency | Cost |
| --- | --- | --- | --- | --- | --- |
| Live Genie, target 40 intents | Pending | Pending | Pending | Pending | Pending |

Before submission, add the live app and MCP URLs, tested install and run commands, environment variable names, model and run metadata, measured results, known limitations and a link to a sanitized report. See [scoring rules](evals/AGENTS.md).
