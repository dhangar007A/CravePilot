# CravePilot · Twiggy and Genie

Twiggy is a six-city food delivery prototype for India AI Open. The goal is to let Genie and third-party assistants use the same authenticated MCP tools to find meals, review a cart and place a simulated order.

**Current status** — The checkout decision policy, its TypeScript tests and dataset preparation run locally. Database transactions, the API, MCP service, web app, live evaluations and deployment are pending.

**Repository** — [dhangar007A/CravePilot](https://github.com/dhangar007A/CravePilot)

## Start here

[Build plan and scorecard](docs/BUILD_PLAN.md) · [Agent assignments](AGENTS.md) · [Architecture](ARCHITECTURE.md) · [Contract](docs/CONTRACT.md) · [Dataset](docs/DATASET.md) · [Release checklist](docs/RELEASE.md)

### Run the checkout policy tests

Use Node.js 22.12 or newer and npm. These checks require no provider credentials, database or challenge archive.

```sh
npm ci
npm run typecheck
npm test
```

The [checkout policy](packages/commerce/src/checkout.ts) decides whether to reject an approval, require a second confirmation or allow a transaction to commit. The [tests](packages/commerce/test/checkout.test.ts) include a delayed yes on a ₹2,860 cart and the exact ₹2,000 boundary. See [the architecture](ARCHITECTURE.md#failure-handling) for outstanding integration tests.

### Prepare the challenge data

Use Python 3.10+ with the standard library. Place the [original challenge ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) in the repository root with its original name. On this workstation the file is already present.

```powershell
python scripts/prepare_data.py
python scripts/prepare_data.py --check
```

The first command verifies the archive and stages the three JSON files in `data/twiggy_genie_v1/`. It preserves existing files and stops on differences. The second verifies the staged bytes. Both commands accept a path to the archive as a positional argument. The data stays local. Seeding PostgreSQL is a separate implementation step.

### Test token and MCP connection

Planned interface, pending implementation. Once the service is running, replace the example origin with the deployed HTTPS origin or use localhost during development.

```powershell
$base = 'http://localhost:3000'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
```

Each POST must create a fresh user and return `{"token":"..."}`. In MCP Inspector choose Streamable HTTP, connect to `<base>/mcp` and set the `Authorization` header to `Bearer <token>` using the value of `$session.token`. Keep it private. List tools, call `get_menu` with `{"restaurant_id":"R001"}` and verify `D0010` cannot enter this user's cart. See [checkout examples](docs/CONTRACT.md) for the successful path.

## Evaluation results

No end-to-end run yet. Dataset validation does not measure ordering quality.

| Run | Task success | Constraint violations | Mean tool calls | Mean and p95 latency | Cost |
| --- | --- | --- | --- | --- | --- |
| Live Genie, target 40 intents | Pending | Pending | Pending | Pending | Pending |

Before submission, add the live app and MCP URLs, tested install and run commands, environment variable names, model and run metadata, measured results, known limitations and a link to a sanitized report. See [scoring rules](evals/AGENTS.md).
