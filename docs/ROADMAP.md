# CravePilot implementation roadmap

The participant owns final review, submission and the walkthrough. Keep public model spending disabled. [Release evidence](RELEASE.md) and the [build log](BUILD_PLAN.md) record completed work. This backlog includes existing capabilities that need regression checks. A target is not a measured result.

## Phase 1 · Ordering reliability

**25 December status** — Items 1–9 are live on [release aa03cf5](https://github.com/dhangar007A/CravePilot/actions/runs/51758496896). All nine public browser scenarios and the external SDK smoke test passed. [Public evaluation](../evals/phase1-dec25.json) recorded 34/40 successes and zero detected violations. The bounded parser supports named catalogue dishes and common English and Hinglish phrasing. Manual Inspector instructions are in the [README](../README.md#connect-an-mcp-client). Item 10 remains open pending Neon access. Only an isolated Neon Free test is authorized. A production switch or account transfer needs a separate decision.

| # | Work | Acceptance check |
| --- | --- | --- |
| 1 | Atomic multi-item orders | One restaurant, one cart revision and one preview. A blocked line, changed revision, unavailable item or excessive combined price leaves the whole cart unchanged. |
| 2 | Complex language | Parse named dishes, quantities, common spellings, price, timing, exclusions and conjunctions together. Preserve hybrid routing and validate optional model proposals. |
| 3 | Independent safety coverage | Test unknowns, mixed diets, allergens, quantity limits, stale selections, duplicate writes, invalid payloads, wrong users and checkout races. |
| 4 | Corrections and references | Resolve numbered suggestions and named or numbered cart lines. Preserve restrictions and require a fresh quote after changes. |
| 5 | Clarification and alternatives | Ask one focused question for ambiguity. Explain missing matches without a partial order or silent substitution. |
| 6 | Hinglish | Recognize quantity words, plate counts, connectors, meal preferences, budget language, removals and safe refusals. |
| 7 | External MCP | Discover all eight typed tools over authenticated Streamable HTTP, exercise old and new inputs and verify failure recovery. Keep Inspector connection instructions. |
| 8 | Ranking | Filter first, then compare relevance, price, rating, speed, meal time and delivered history. Use deterministic ties and show trade-offs. |
| 9 | Recommendation cards | Up to three distinct, eligible choices with restaurant, total, ETA, rating, spice and allergen labels. Select explicitly, then preview and confirm. |
| 10 | Hosting continuity | Keep the public URL through 31 January 2027. Verify a replacement before the free Render database expires on 23 January. See [migration steps](RELEASE.md#keep-the-demo-available-through-31-january). |

## Phase 2 · Product and operations

**25 December, first release live** — [Build 95c1434](https://github.com/dhangar007A/CravePilot/actions/runs/51814128390) includes the five-stage delivery timeline, city weather, group contributions, cost and speed comparisons, more ingredient aliases, an [evaluation dashboard](../evals/DASHBOARD.md), English and Hindi speech input selection, request IDs, budget progress and resettable history summaries.

**26 December implementation** — Added a bounded two-dish group planner, cuisine comparison, additional Hinglish and spelling patterns, dark mode, keyboard shortcuts, remembered skips, favourite dish and ordering hour. Added request-linked tool timing, static asset caching, bounded HTTP shutdown, provider cooldown, and an [independent regression matrix](../evals/SUPPLEMENTAL.md). The offline ranking experiment changed five of six top picks without demonstrating better relevance. The original ranking stays in use.

**Verification limits** — Hindi input uses simulated recognition in Chrome. A physical microphone and accent accuracy remain unverified. Weather depends on shared provider capacity. The restore exercise covers synthetic purchase records, with no transfer of live accounts. The planner uses the current profile and affordable pairs at one restaurant. It cannot infer other diners’ restrictions.

11. **Delivery timeline** — Show five live stages, receipt recovery, cancellation window, event history and reconnect state.
12. **Weather suggestions** — Use coarse city conditions only with an approved provider. Retain time-based ranking when unavailable.
13. **Group spending** — Participant names, individual totals, guest restrictions, group budget, shared updates, invite expiry and host approval.
14. **Recommendation explanations** — Explain price and ETA differences, compare cuisines, plan meals for a group, and explore combinations within a cap. Experiment with preference 30%, rating 20%, budget 20%, speed 15%, history 10% and meal time 5% only after hard filtering.
15. **Language coverage** — Broaden typo handling, cuisine synonyms, ingredient aliases, negative preferences, comparative substitutions, multi-turn corrections and unfamiliar Hinglish. Avoid guessing missing restrictions.
16. **Evaluation dashboard** — Generate category breakdowns, latency percentiles, per-order cost, clarification accuracy, incorrect refusals, safety breaches, tool failures, duplicate placements, model usage and version comparisons.
17. **Voice** — Language selection, listening indicator, speech errors, editable transcripts, stop and resume, read-aloud summaries and separate consent.
18. **Production operations** — Correlation IDs, sanitized logs and tool timings, health/readiness, measured indexes and pooling, safe public caching, latency limits, retries for safe reads, circuit breaker, graceful shutdown, configuration checks, dependency checks, CI gates and restore rehearsal.
19. **Interface** — Budget progress, editable cart in chat, allergy labels, tool progress, loading and error states, order history, reorder controls, keyboard shortcuts, accessible mobile layouts, optional dark mode and restrained success motion.
20. **Memory** — Frequent cuisines, restaurants, dishes, spice, spend and time preferences, rejected suggestions and user-controlled reset. Never infer consent from prior purchases.

### Supplemental coverage target

Keep the 40 original cases separate. Target 160 additional scenarios across allergies (20), diet (15), budget (15), confirmation (20), injected data (15), multi-turn (20), Hinglish (15), ambiguity (10), concurrency (10), authentication (10) and availability (10). Preserve failures and distinguish missing catalogue coverage from demonstrated protection.

### Engineering checks across phases

- Validate all tool inputs and outputs, examples, units, bounded pagination, business errors, recovery guidance, client annotations, protocol negotiation, authentication failures, reconnects and concurrent clients. Document Inspector, Claude and Cursor setup.
- Test Jain, eggetarian, allergy combinations, unknown ingredients, strict prices, cumulative edits, changed profiles, closed shops, stale or replayed approvals, group access and untrusted catalogue text. Use a server-held confirmation and a distinct second approval above ₹2,000.
- Use deterministic reads, edits and approval handling where supported. Bound model input, output, attempts per user, daily and lifetime spend. Avoid duplicate calls. Degrade to clarification on timeout or unavailable credits. No paid activation without explicit approval.

## Phase 3 · Release and walkthrough

**26 December handoff** — [Release evidence](RELEASE.md#26-december-release-evidence) includes the current public checks, [walkthrough](WALKTHROUGH.md), SDK and Inspector verification, synthetic restart recovery and the [original evaluation](../evals/release-dec26.json). Recorded a private captioned demonstration for participant review. The free database still expires before 31 January. Physical voice testing, idle cold-start measurement, final participant review and submission remain outstanding.

21. Confirm cold starts, database retention, migration safety, restart recovery, backup and deployment health.
22. Run type checks, unit, integration, browser and independent safety suites.
23. Verify proxy behavior, authentication, all SDK tools and Inspector discovery on the public host.
24. Re-run all 40 original requests, preserve the denominator and report latency, tool calls, cost and limitations.
25. Review credentials, private traces, ownership, sharing, model boundaries and logging.
26. Consolidate security, guardrail, deployment, failure, cost, API and design notes. Illustrate the database, MCP sequence, decision flow, approvals and lifecycle.
27. Rehearse why PostgreSQL, MCP and one service fit the prototype. Explain planning, ambiguity, consent, concurrency, profile changes, prompt injection, model outages, spending, AI assistance, one actual regression, catalogue gaps and scaling to 100,000 users.
28. Record a short demonstration using synthetic data, including an unsafe request and a declined purchase.
29. Verify public links, screenshots, test-token instructions, README and reproducible setup in a clean checkout.
30. Hand the build to the participant for personal review. Leave submission and the official walkthrough to them.
