# Release and walkthrough checklist

Use this checklist with [the build plan](BUILD_PLAN.md). Target a tested submission by 25 December IST. The brief gives a date without a precise cutoff in this workspace.

## Repository and deployment

- [ ] Confirm the official unlock timestamp and submission cutoff. Use a new public GitHub repository created after unlock. Verify its creation timestamp and logged-out visibility. Local Git initialization does not satisfy the public repo rule.
- [ ] Review tracked files and history for credentials, raw user data, private traces and archives. Keep provider keys and database URLs in deployment secrets. Publish a placeholder-only environment example. Obtain the owner's go-ahead for external publication.
- [ ] Rebuild from a clean checkout and empty database. Fetch the original archive, verify it, run migrations and seed twice. Check all six cities and stable IDs. Run typecheck, lint, tests and production build. Put tested commands in README.
- [x] Release `9b4111e` passed public HTTPS, origin rejection, rate limit headers, authenticated MCP, streaming chat and SSE cursor checks on 24 December. A synthetic cart created before deployment retained its token, revision and contents after migration. Verified chat clarification, preview and decline without model use.
- [x] On 24 December 2026, `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com` passed against release `2b9404a` with @modelcontextprotocol/sdk 1.32.3 over Streamable HTTP. Three independent tokens exercised all eight tools. Rejected cross-user access, replay, a closed shop and a peanut dish. Verified event cursor resumption and separate approvals for ₹2,860. Both simulated orders were cancelled.
- [ ] Run the final evaluation and publish measured aggregates, selected IDs, cost assumptions and limitations. Rerun after behavior changes. Replace proposal language in README and ARCHITECTURE with tested facts.
- [ ] Verify the web demo in a clean browser on desktop and mobile. Check every submitted link without owner credentials. Confirm final submission with the owner and keep a receipt.

## Group order demo

On 24 December, [release a10df30](https://github.com/dhangar007A/CravePilot/actions/runs/51584812945) passed all four public Chrome flows and the SDK smoke test. To repeat the group check, set `$env:TEST_URL='https://cravepilot-genie-1ib8.onrender.com'` and run `npm run test:e2e -- --grep "mobile friend"`. The test uses two clean browser contexts and places one simulated order.

For a manual walkthrough, use a laptop and a phone in separate sessions. Set the laptop guest's budget to ₹1,500 and order idli from Chaat Hub 1. Create an invite in the cart. Add Mysore Masala Dosa on the phone. Point out that the first approval disappears. Review the revised cart and approve on the laptop. Reload on the phone to demonstrate closure. Never show a usable invitation or bearer token in a public recording.

## Three-minute demo

| Time | Action | Evidence |
| --- | --- | --- |
| 0:00–0:35 | Sign in as a Bengaluru vegetarian with peanut allergy. Request a spicy meal under ₹300 in 30 minutes. | Show tool calls, listed allergens, a valid ETA and full cart price. |
| 0:35–1:05 | Say “make it two” with the original cap. Decline a budget increase. | No silent overrun. Show the unchanged cart, request a fresh quote for one and approve. |
| 1:05–1:30 | Watch the resulting order advance. | Show the returned order ID, pushed status and tracking on refresh. |
| 1:30–2:05 | In Inspector demonstrate a blocked peanut dish and a replayed confirmation. | Show the tool errors and unchanged order count using a prepared test session. |
| 2:05–2:35 | Use a Pune profile with a ₹3,000 budget. Add ten `D0407` items. | Show ₹2,860, a second question after the first approval and no premature order. |
| 2:35–3:00 | Show one real failed eval and the regression test. | Explain the observed behavior, the fix and measured rerun. |

## Walkthrough questions

- **Why a server confirmation ID?** Demonstrate the stored owner, quote, validity window and single-use transaction. Show what changes when a cart is edited or two calls race.
- **When does Genie ask?** Compare an empty conversation with a focused cart line for “make it two”. Explain how hard safety conflicts, ambiguity and insufficient consent produce different responses.
- **What did an eval teach you?** Use a saved, redacted before-and-after case. Distinguish an implementation defect from an unavailable menu item. If an issue remains, state it plainly.
