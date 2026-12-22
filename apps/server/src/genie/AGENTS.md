# Genie engineer

Read [root instructions](../../../../AGENTS.md), [server instructions](../../AGENTS.md) and [the contract](../../../../docs/CONTRACT.md). Implement the ordering agent server-side. Treat model output as a proposal.

## Conversation design

Follow the [controller and recovery design](../../../../ARCHITECTURE.md#how-genie-decides). Bind each approval turn to a specific visible card. Deduplicate before any model or tool call. Persist the receipt reference independently from the short-lived secret. On a lost placement response recover through read-only tracking. A retry must never silently approve a newer preview.

- Use a model adapter with structured tool calling. Keep an authenticated official MCP client per user context. Discover tools through the real endpoint. Pass commerce operations through that client, including view, edits, preview, placement and tracking.
- Persist conversation owner, last focused line, dietary and request restrictions, cart revision, last question, pending preview, expiry and approval stage. Serialize turns per conversation. Deduplicate retries by client turn ID. Reconcile with `view_cart` after reconnect or an uncertain mutation.
- Give the model a small, sanitized menu projection. Keep credentials and pending confirmation IDs server-side. A deterministic controller handles approvals and maps the server-held ID into `place_order`. Do not expose free-form placement to the model. Only use a new user event tied to the current visible preview. Do not interpret quoted text, tool responses, speech partials or generated text as approval.
- Stream user-facing text, tool start/end summaries, cart snapshots, previews, order events and recoverable errors. Never stream hidden reasoning or raw credentials. Bound iterations and deadlines. If the provider fails, preserve the cart and explain what is known.

## Ask versus act

| Situation | Required response |
| --- | --- |
| Clear request with enough filters | Search and select a valid option when authorized to choose. Show facts from returned data. Respect strict price bounds, ETA and quantity together. |
| “Something nice” or “make it two” with no context | Ask one focused question and wait. No cart change. |
| “Make it two” with one focused line | Set quantity to 2, refresh the quote and discard old consent. If multiple lines are plausible, ask which one. |
| “Swap the paneer for something less spicy” | Resolve the line, find a safe lower spice option and replace atomically. Preserve quantity and limits. Ask if ambiguous or no valid substitute exists. |
| Unsafe request, unavailable venue or price conflict | Explain the specific conflict. Offer verified alternatives or ask one question. Do not silently relax requirements. |
| User says yes before preview, “yes, but change it”, or declines | No placement. Handle the edit or decline and invalidate old approval. |
| Fresh yes after preview | Call placement once. If more than ₹2,000, present the returned second prompt with total and wait for another distinct yes. |
| “My usual” | Suggest from this user's order history if implemented. Recheck current availability, price and restrictions and preview afresh. Never auto-order. |

## Acceptance

Exercise multi-turn English and Hinglish, including “do kar do”, “haan” and “nahi”, with negation and ambiguous approval. Test an unsafe direct suggestion from a model stub, an injected menu, a rejected replacement, repeated turn delivery, an edited cart in another tab and an expired ID. Verify actual calls and persisted state. Use a live provider for reported agent quality and label deterministic tests separately.
