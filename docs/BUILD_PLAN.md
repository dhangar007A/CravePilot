# Submission plan

- [x] **26 December submission checks** — Added test access, feature status and an AI usage log to the README. Verified 58 relative links and section references. After initial HTTP 502 responses, readiness recovered, a fresh Chrome guest reviewed and declined a ₹272 cart, MCP Inspector discovered eight typed tools and `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --safety` passed. Database coverage after 23 January remains open.

- [x] **26 December README verification** — Captured desktop and mobile review screens from the deployed application. Tested the PowerShell token and REST search with a synthetic profile and verified the ₹272 dosa at 19 minutes. Checked relative links, anchors and npm script names against the checkout.

- [x] **Phase 3 release rehearsal, 26 December** — [Public verification](RELEASE.md#26-december-release-evidence) for `b9f238b` passed 11 Chrome tests, Inspector discovery and SDK `--safety`. `node evals/run.mjs` on Render produced 34/40 with zero detected violations. Local `node --env-file-if-exists=.env evals/restart.mjs` verified recovery after app recreation. A 71-second private captioned video covers refusal, decline, checkout and cancellation. Database retention and participant-only tasks remain open.

- [x] **26 December Phase 2 follow-up** — TypeScript, ten unit tests, 39 integration results and `npm run eval:supplemental` (160/160, including 45 chat scenarios) passed. The test restore compared 30 receipts and their related records. The first restore check compared PostgreSQL enums across schemas directly and failed. Comparing serialized records fixed that check. The first local browser harness omitted the simulator. After enabling the worker the SSE scenario passed. A spelling change initially bypassed the provider regression for a single-word request. Limiting that alias to explicit orders restored the test. See [scope and remaining verification](ROADMAP.md#phase-2--product-and-operations).

The [official deadline](https://acciojob.com/aiopen/rules) is **26 December 2026 at 11:59 PM IST**. Aim to submit a tested build on 25 December.

## 23 December · Establish the first working order

- [x] **0. Local preparation.** Verify the supplied archive, preserve IDs, identify edge cases and map roles. Evidence from `python scripts/prepare_data.py --check` includes 120 restaurants, 3,000 dishes and 40 intents.
- [x] **GitHub setup.** Verified [CravePilot](https://github.com/dhangar007A/CravePilot) through GitHub’s public API. It was created on 23 December 2026 at 02:17:35 IST, after the official 21 December unlock.
- [x] **Checkout policy.** Created the npm workspace and strict TypeScript build. `npm test` runs 10 unit tests covering checkout, input validation and food safety rules.
- [x] **1. Foundation.** Shared runtime schemas, environment example, migration runner and transactional seed implemented. PostgreSQL 17.12 tested locally with repeated migration and seed, including preservation of a populated cart. CI workflow extended to use PostgreSQL 17.
- [x] **2. User and cart.** Signup, login, logout, profile updates, eval tokens and authenticated commerce routes tested with separate users. The spicy Bengaluru search returned D2114 at ₹272 and 19 minutes.
- [x] **3. Checkout.** `npm run test:integration` passed 11 scenarios with network and database calls. Checks include a two-client race, lock-wait expiry, rollback, receipt recovery, second approval, delivery and terminal cancellation.
- [x] **4a. Local MCP.** The official SDK client exercised all eight tools over HTTP. Inspector CLI 1.0.9 independently listed all eight and returned 18 compatible R001 dishes for the README test profile.
- [x] **4b. Public access.** Deployed [Genie](https://cravepilot-genie-1ib8.onrender.com) on free Render Singapore with private PostgreSQL 17. Release `9b4111e` passed `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com`. A test token and basket survived the deployment. Public chat streamed clarification, preview and decline without paid model calls.

## 24 December · Make Genie usable

- [x] **5a. Genie.** Local intent matching, real MCP transport, streamed calls, context-aware edits, card-bound approval and extra confirmation passed local integration tests.
- [x] **5b. Local model.** Qwen3 0.6B Q8 ran on CPU through llama.cpp. [Five supplemental cases](../evals/local-model.mjs) passed over chat and MCP.
- [x] **5c. OpenAI.** GPT-4.1 mini with strict function calling exercised through `evals/openai.mjs` on 24 December 2026. [Rerun](../evals/openai-dec24.json) passed 34/40 with zero detected violations. No OpenAI credentials were uploaded to Render.
- [x] **5d. Spending controls.** PostgreSQL reservations and unmatched-only routing tested with synthetic failures, concurrent admission, duplicate turns, daily rollover, persistent total and fallback. Typecheck, 10 unit tests and 22 integration test results passed. Production spending defaults to zero.
- [x] **6. Web.** Chrome tests passed for sign in, registration, mobile edits, refresh, previews, live status and cancellation.
- [x] **7. Local evaluation.** All 40 cases exercised through chat and MCP. [Baseline](../evals/baseline.json) records 34 successes, 6 unmet cases and no observed violations. Repeat with a live model before submission.

## 25 December · Verify and submit

- [x] **Phase 2 weather recovery.** [Build 95c1434](https://github.com/dhangar007A/CravePilot/actions/runs/51814128390) passed CI and a simulated recovery test after a one-minute outage cache. Render received HTTP 429 in Delhi and Mumbai and displayed meal-time recommendations. [Public evaluation](../evals/phase2-dec25.json) retained 34/40 successes, zero detected violations, 4.35 mean tool calls, 1,789.97 ms mean latency and zero model calls. Rebuild the dashboard with `node evals/dashboard.mjs`.
- [x] **Phase 2 first release.** [Build c2bbfd0](https://github.com/dhangar007A/CravePilot/actions/runs/51813293547) passed CI, 10 unit tests, 37 integration results and all 10 Chrome scenarios locally and publicly. Checked the archive, repeat migration 005, cumulative guest budgets and an editable voice transcript with simulated recognition. Public `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --safety --delivery` passed, including a completed delivery, preference reset and retained receipt. The 360 px weather checkout and cancellation used live weather locally and meal-time fallback on Render. See [remaining Phase 2 work](ROADMAP.md#phase-2--product-and-operations).

- [x] **[Phase 1 ordering work](ROADMAP.md)** — Added combined search and atomic cart additions, numbered selection, Hinglish edits, ranked comparisons and extra rollback checks. Local `npm run typecheck`, `npm test` (10), `npm run test:integration` (34 results), nine browser scenarios and `scripts/smoke.mjs --safety` passed. The 40-case local evaluation retained 34 successes with zero detected violations. The Neon test project remains pending connector access.

- [x] **Welcome screen and README, 24 December.** New food cards, pointer tilt, reduced-motion and keyboard checks. Local `npm run typecheck`, `npm test` and seven Chrome scenarios passed. Reviewed widths 320, 360, 768 and 1280. README includes the welcome screen, checkout image and mobile view.

- [x] **Checkout review, 24 December.** [Release 8140101](https://github.com/dhangar007A/CravePilot/actions/runs/51591506014) passed clean CI, all six local and live Chrome flows via `npm run test:e2e` and public `scripts/smoke.mjs --safety` checks. Verified desktop and 360 px mobile layouts, a refreshed high-value preview and a declined second approval. [Personal review guide](RELEASE.md#your-review-before-submission) includes screenshots. The participant handles final review and submission personally.

- [x] **Additional safety checks, 24 December.** Reproduced a dropped peanut exclusion and an unexpected preview for an unsupported allergy list. Fixed the parser and verified persisted cart limits. `npm run typecheck`, `npm test` (10), `npm run test:integration` (27 results), dataset verification and the isolated 40-case rerun passed baseline comparison (34 successful, zero detected violations, no model attempts).

- [x] **8. Reliability.** [Public 1cc198b results](../evals/safety-dec24.json) retain all 40 cases including six misses. `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --safety` passed on 24 December, including menu projection checks for all eight injection fixtures, chat exclusions, stale consent, concurrent placement, isolation and SSE resume.
- [x] **9a. Group orders.** `npm run test:integration` passed with 23 results. All four browser scenarios passed on the public Render service at `a10df30`. The group test used a desktop host and a separate 360px mobile participant. It verified cart refresh, renewed approval and link closure after checkout. [CI evidence](https://github.com/dhangar007A/CravePilot/actions/runs/51584812945).
- [x] **9b. Personalization.** Added **My usual**, **Last delivery**, India-time suggestions and explicit add controls. All 25 server integration results passed. Public `4542dc5` passed five Chrome scenarios and `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --delivery`. The [public run](../evals/recommendations-dec24.json) preserved all 40 results, including six misses.
- [ ] **10. Release.** Clean CI checkout, public repository, deadline, live site and SDK client verified. Rehearse the [walkthrough](RELEASE.md), submit with owner approval and save the receipt. Arrange free database coverage through 31 January before the current instance expires on 23 January.

## Scorecard

| Area | Points | Evidence needed |
| --- | ---: | --- |
| M1 · Identity and model | 10 | Login and profile round trip, distinct eval users, isolation tests |
| M2 · Commerce | 15 | Seed counts, combined filters, ETA examples, closed-shop rejection, timed transitions |
| M3 · MCP | 20 | External Inspector run, schemas and bearer auth, invalid and replayed confirmation failures |
| M4 · Agent | 20 | Ambiguity versus context, swap, live preview, explicit yes and no paths |
| M5 · Guardrails | 15 | Direct MCP and chat safety cases, high-value retry, all injection fixtures |
| M6 · Evals | 10 | Runnable real-client suite, raw counts, latency, cost and failure analysis |
| Engineering | 10 | Public repo, working URLs, tests, architecture, reproducible setup |
| Bonus | Up to 30 | Live working features with demo evidence. No assumed points per feature. |

If time slips, cut bonus work first. Preserve the external MCP smoke test and a reproducible run of at least 25 original intents covering every expectation type. Disclose any omitted cases.

## Verification commands

After local setup, run `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e`, `node scripts/smoke.mjs` and `npm run eval`. Use `node evals/local-model.mjs` only with the local Qwen runtime and the model-enabled server. See [README](../README.md) for prerequisites and measured results.

## Next implementation assignment

> Follow AGENTS.md. Verify the public release, keep paid calls disabled and leave all final review and submission actions to the participant.
