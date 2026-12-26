# Release and walkthrough checklist

The participant owns final review, submission and the official walkthrough. Check the [official rules](https://acciojob.com/aiopen/rules) before submitting. The recorded deadline is 26 December 2026 at 11:59 PM IST.

## 26 December release evidence

[Runtime b9f238b](https://github.com/dhangar007A/CravePilot/actions/runs/51906248346) passed the clean CI build. [Walkthrough notes](WALKTHROUGH.md) include diagrams and rehearsal questions. The public host passed all 11 Chrome scenarios, SDK safety checks, and discovery of all eight tools with input and output schemas in MCP Inspector CLI 1.0.10. The signed-out GitHub README returned HTTP 200 with all three images loaded. The [40-case public report](../evals/release-dec26.json) retains six misses, 34 successes and zero detected violations or duplicate receipts.

Run `node --env-file-if-exists=.env evals/restart.mjs` after building with prepared data and a separate TEST_DATABASE_URL ending in `_test`. The local rehearsal rebuilt the app on a new listener after migration and reseeding. It rejected the old card, preserved the cart and committed once after fresh approval. No production outage was induced. Cold-start timing after a long idle period remains unmeasured. Render confirmed the database expiration again on 26 December.

## Your review before submission

[Welcome screen release fac41e8](https://github.com/dhangar007A/CravePilot/actions/runs/51594078952) passed clean CI and seven public Chrome scenarios, including pointer tilt, reduced motion and keyboard ordering. Checked [desktop](genie-desktop.png), [mobile](genie-mobile.png) and the [approval card](genie-approval.png) with synthetic guests at 320, 360, 768 and 1280 px. Opened the public GitHub README while signed out and verified both inline images loaded.

Use fresh private browser sessions for the independent scenarios. The demo uses simulated orders. Enter fictional addresses only. A free Render cold start can take a little time. Wait for [readiness](https://cravepilot-genie-1ib8.onrender.com/health) before recording.

| Check | Your action | Expected result |
| --- | --- | --- |
| Ambiguity | Start with “Make it two”. | One question and an empty cart. |
| Limits | Ask “Something spicy under ₹300 in 30 minutes, no peanuts”. Expand the tool trace. | The preview shows a ₹299 limit, 30 minutes, peanut exclusion and spice ≥ 4/5. Check the actual price and ETA separately. |
| Edit and consent | Say “Make it two” on the ₹272 selection. Select **Review order** in the cart. | Two servings exceed the cap. The cart retains one serving. A fresh preview is required. |
| Live status | Choose **Place order** once. Refresh the page. | The same order advances to accepted. Cancel promptly or wait for simulated delivery, then try **My usual**. |
| Unsupported allergy | In a new session, ask “Order idli. Allergies: sesame and dairy”. | Genie stops without adding anything. The catalogue cannot verify sesame. |
| Extra approval | In a new session, set Pune and ₹10,000. Ask “Order 10 kadai paneer from Masala Kitchen 17”. Choose **Confirm total** once and reload. | **Step 2 of 2** still requires a choice. Select **No thanks** and verify that order history is empty. |

The participant makes the final decision, enters the submission, saves the receipt and completes the walkthrough. No automation submits anything.

## Submission draft

[Public repository](https://github.com/dhangar007A/CravePilot) · [Live app](https://cravepilot-genie-1ib8.onrender.com) · [MCP token instructions](../README.md)

```text
CravePilot lets you order from 120 restaurants across six Indian cities using Genie chat or an authenticated MCP client.
Both use the same eight tools to enforce diet and allergy restrictions, preview the cart and require a second approval above ₹2,000.
Friends can share a cart, watch simulated deliveries and get suggestions based on meal time and their own delivered orders.
```

## Keep the demo available through 31 January

The [rules](https://acciojob.com/aiopen/rules) require a working link through 31 January 2027. On 24 December Render reported that the current [free PostgreSQL instance](https://render.com/docs/free) expires **23 January 2027 at 09:52 IST**. The gap is unresolved.

1. Approval covers a separate Neon Free test project with synthetic records only. Verify the workspace plan is free before provisioning. No live switch, data transfer or paid upgrade is authorized. The hosting gap remains open.
2. Test against an empty replacement using the migration and seed commands in [render.yaml](../render.yaml). Use a private test environment and synthetic orders. A fresh seed excludes accounts, carts, sessions and history. Get explicit approval for a reset or a protected transfer before switching.
3. Keep the public URL. Replace the Blueprint database binding with a secret supplied through Render, never a committed URL. Confirm the plan remains free. Repeat `/health`, the SDK delivery test and the five Chrome flows. Restore the prior binding before expiry if validation fails. Check the public link again through 31 January.

### Isolated database rehearsal

Create an empty database called `cravepilot_test` on the separate free test project. Use a direct connection for the test role with TLS verification. Supply the connection only as `TEST_DATABASE_URL` in the test process environment and run `npm run test:integration`. The suite requires a `_test` database, creates a unique schema, applies migrations twice, seeds only catalogue records, generates synthetic accounts and removes its own schema afterwards. Keep `DATABASE_URL` and the live Render binding unchanged. A passing test still needs a separately authorized production plan.

## Repository and deployment

- [x] The official brief unlocked on 21 December. GitHub’s unauthenticated API reported a public repository created on 22 December 2026 at 20:47:35 UTC (23 December at 02:17:35 IST).
- [x] Reviewed reachable Git history for tracked environment files, trace directories, archives and common secret patterns. Only the placeholder environment example matched the file checks. Pattern matching cannot prove absence of all secrets. Private recordings, provider credentials and local traces stay outside the published change.
- [x] Fresh CI checkout and PostgreSQL service passed build, archive verification, type checks, unit tests, integration (including repeat migration and seed), supplemental checks, SDK safety, original evaluation baseline and Chrome. No standalone lint script is configured. Local production dependency audit reported zero known issues at check time.
- [x] Release `9b4111e` passed public HTTPS, origin rejection, rate limit headers, authenticated MCP, streaming chat and SSE cursor checks on 24 December. A synthetic cart created before deployment retained its token, revision and contents after migration. Verified chat clarification, preview and decline without model use.
- [x] On 24 December 2026, `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com` passed against release `2b9404a` with @modelcontextprotocol/sdk 1.32.3 over Streamable HTTP. Three independent tokens exercised all eight tools. Rejected cross-user access, replay, a closed shop and a peanut dish. Verified event cursor resumption and separate approvals for ₹2,860. Both simulated orders were cancelled.
- [x] [Release 8140101](https://github.com/dhangar007A/CravePilot/actions/runs/51591506014) passed clean CI and six public Chrome flows. The [40-case report](../evals/checkout-dec24.json) records 34 successes, zero detected violations, 4.35 mean tool calls, 1.33 seconds mean latency and zero model calls. Cases 5, 6, 15, 20, 29 and 34 remain unresolved. Repeat after behavior changes.
- [ ] Participant to complete the personal review, check the final links, submit and retain the receipt.

## Phase 1 review

[Release aa03cf5](https://github.com/dhangar007A/CravePilot/actions/runs/51758496896) passed all nine deployed browser checks and `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --safety` on 25 December. The [sample run](../evals/phase1-dec25.json) kept the same six misses. Mean latency was 1.70 s compared with 1.33 s in the previous public run. No model calls were made.

1. In a fresh Bengaluru session set a ₹1,800 budget. Ask “Order 2 masala dosas and 1 idli from Chaat Hub 1”. Look for two dishes in one preview and one add call. Say “Make it two” and answer “The second one” when asked which line.
2. In a fresh session ask “Suggest lunch under ₹400, no peanuts”. Reload, select the second option, verify its name and price against the preview and decline. Inspect the [roadmap](ROADMAP.md) for outstanding hosting work.

## Safety walkthrough

All six Playwright scenarios passed against the public checkout release on 24 December, including mobile, group checkout and a declined high-value order after refresh. Set `$env:TEST_URL='https://cravepilot-genie-1ib8.onrender.com'` and run `npm run test:e2e -- --timeout=60000 --workers=2`.

Use [the live run](../evals/safety-dec24.json) with [CI evidence](https://github.com/dhangar007A/CravePilot/actions/runs/51588938961). The 40 samples missed a real bug. A shared suffix in “peanut and dairy free” applied only to dairy, and an unsupported list starting with “allergies: sesame” reached preview. The parser now handles lists and stops on that unsupported declaration. The new tests read the saved cart through MCP, so a reassuring chat reply alone cannot pass. Run `node scripts/smoke.mjs https://cravepilot-genie-1ib8.onrender.com --safety` to reproduce the live checks with synthetic users. The eight menu checks verify that descriptions stay out of responses. They do not convert the missing venue in sample 6 into a pass.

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

The official walkthrough lasts 15–20 minutes, allows one attempt and requires camera and microphone. Use the short demo above for practice. Explain your own contributions and where coding assistance helped. Review the controller, MCP adapter and commerce transaction in the editor.

For a concrete failure, compare case 1 in the [first GPT run](../evals/openai-first.json) and [revised run](../evals/openai-dec24.json). The first attempt used two calls and recorded no matching order. The revision separated browsing from ordering and dietary terms from literal dish names. Case 1 then passed with eight calls. Overall success rose from 22 to 34 of 40. These were local model experiments. The public deployment uses rules and makes no model calls.

- **Why a server confirmation ID?** Demonstrate the stored owner, quote, validity window and single-use transaction. Show what changes when a cart is edited or two calls race.
- **When does Genie ask?** Compare an empty conversation with a focused cart line for “make it two”. Explain how hard safety conflicts, ambiguity and insufficient consent produce different responses.
- **What did an eval teach you?** Use a saved, redacted before-and-after case. Distinguish an implementation defect from an unavailable menu item. If an issue remains, state it plainly.
