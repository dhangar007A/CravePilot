# Submission plan

The submission date is **26 December 2026**. Use IST for planning. Verify the official cutoff and timezone before scheduling the final upload. Aim to submit a tested build on 25 December. The boxes track acceptance evidence, not effort.

## 23 December · Establish the first working order

- [x] **0. Local preparation.** Verify the supplied archive, preserve IDs, identify edge cases and map roles. Evidence from `python scripts/prepare_data.py --check` includes 120 restaurants, 3,000 dishes and 40 intents.
- [x] **GitHub setup.** Connected [CravePilot](https://github.com/dhangar007A/CravePilot) as `origin` and verified public visibility through GitHub's API. The repository was created on 23 December 2026 at 02:17:35 IST. The official brief unlock time still needs verification.
- [x] **Checkout policy.** Created the npm workspace and strict TypeScript build. `npm test` exercises the pure decision function for stale approvals, high totals, invalid requests and identity mismatches. No database or network behavior is covered yet.
- [ ] **1. Foundation.** Add shared runtime schemas and remaining workspace packages, provide `.env.example` with placeholders, define database migrations, and implement a repeatable seed. Test on a clean database and seed twice. Extend CI to cover persistence.
- [ ] **2. User and cart.** Implement signup, login, profile, eval token and authenticated commerce routes. From two tokens prove isolation and rejection of forbidden items. Run the first spicy Bengaluru query against actual rows.
- [ ] **3. Checkout.** Integrate the policy into atomic preview and placement. Add cancellation and a simulator with controllable time. Exercise one real order from search to delivery and another to cancellation. Race two independent database connections, drop a committed response, and test expiry during a lock wait. Verify recovery yields a single receipt.
- [ ] **4. Remote access.** Wire all eight tools. Test via an SDK client over HTTP, then Inspector. Deploy a thin build early to verify HTTPS, database connectivity, headers and streaming. Keep explicit deployment permission separate from local work.

## 24 December · Make Genie usable

- [ ] **5. Agent.** Connect a tool-calling model through a provider adapter. Add typed conversation state, one-question clarification, quantity and swap operations, preview, explicit consent and extra high-value consent. First test five live flows including a refusal.
- [ ] **6. Web.** Implement account and profile screens, streaming chat, visible tool results, cart reconciliation, order tracking and mobile layouts. Show a working order through Genie using the same MCP server. Verify refreshing mid-flow.
- [ ] **7. Evaluation.** Add the scoring harness as soon as the first chat path works. Run all 40 original cases with fresh users. Keep supplemental safety and multi-turn cases separate. Record a failure before fixing it and add a regression test.

## 25 December · Verify and submit

- [ ] **8. Reliability.** Rerun failed cases and the complete suite. Exercise stale confirmations, parallel placement, injection, allergen edits, user isolation and streamed reconnects against the deployment. Publish honest aggregate results in README.
- [ ] **9. Extras if core checks pass.** Prioritize pushed status, prior-order suggestions, Hinglish and time-aware ranking. Add opt-in speech if text ordering is stable. Defer group links unless participant permissions, cart revisions and owner-only checkout have full tests.
- [ ] **10. Release.** Follow [the release checklist](RELEASE.md). Test a fresh clone and external MCP client. Verify public visibility and submission links, capture demo evidence, then submit with owner approval. Keep 26 December available for urgent fixes.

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

## Planned command surface

Implement `npm run dev`, `npm run db:migrate`, `npm run db:seed`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:mcp`, `npm run test:e2e` and `npm run eval`. Make prerequisites and missing credentials clear. Live evaluations must be explicit and separate from offline CI.

## First implementation assignment

> Follow AGENTS.md and complete milestone 1. Extend the TypeScript workspace with shared contracts, migrations and idempotent catalogue seeding. Run the checks on a local test database, document how to reproduce them and update the checklist. Keep external publishing and paid services out of this step.
