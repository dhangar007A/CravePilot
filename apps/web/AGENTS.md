# Web and product engineer

Read [root instructions](../../AGENTS.md), [architecture](../../ARCHITECTURE.md) and [the contract](../../docs/CONTRACT.md). Build a responsive React and Vite application that makes ordering easy to verify.

## Main flow

1. Offer signup and login, then a concise profile editor for city, delivery address, location, diet, allergens and default budget. Keep active constraints visible and editable. Clear private state and disconnect streams on logout.
2. Put chat and the live cart side by side on desktop. On mobile give the composer room above the keyboard and provide an accessible cart sheet with a persistent total. Show useful starting requests and a clear empty cart. Keep the interface usable on a 360 px screen.
3. Stream readable replies and expandable tool events. Show what was searched, filtered out or changed, with duration and outcome. Hide secrets, raw prompts and private reasoning. Render catalogue strings as escaped text. Use actual restaurant and dish names, Indian currency formatting, dietary labels, spice, listed allergens and ETA.
4. Use the latest authoritative cart revision after every mutation. Discard stale events. Show pending and rejected changes, and let users correct quantities or remove a line. Refresh any pending preview after edits.
5. Present the exact restaurant, items, quantities, destination, ETA and total in a durable preview. Provide explicit confirm and decline actions that submit a new user turn. Disable duplicate submissions. High-value orders must visibly ask again with the amount. Never display an order as placed without an order ID from the service.
6. Add in-chat status events with reconnect, cancellation feedback and terminal states. Keep a visible fallback to refresh status. For optional voice, request microphone access on demand, show editable transcripts and provide a stop control. Require explicit approval after transcription.

## Acceptance

Use browser tests for signup, profile editing, streaming, cart edits, safe rejection, high-value confirmation, decline, reconnect, order status and logout. Exercise keyboard-only interaction, screen-reader labels, focus management, reduced motion, slow requests, network errors and phone and desktop widths. Capture a readable demo with real records. Never substitute static success states for missing backend behavior.
