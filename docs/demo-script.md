# Demo video script (2-5 minutes, face cam visible throughout)

Record at 1080p. Keep the face cam in a corner the whole time. Speak while you click.
Pre-warm the app and Codex before recording: one throwaway run each, approvals pre-accepted.

## 0:00 - 0:20 - The problem
"LLM agents can now take actions, not just answer. The moment an agent can spend money, every
classic failure becomes a financial one: prompt injection becomes a refund, a hallucinated
tool becomes a charge. Countersign is a shopping agent built around one rule: the model may
propose, but it never holds authority."

## 0:20 - 1:10 - Buy something
1. Console. Ask: "buy a mechanical keyboard under 5000 rupees and check out."
2. Point at the streamed steps: plan, searches, offers comparison, cart, checkout.
3. The receipt card appears: "This is rendered by the server from the pending action, not
   from the model's text. The hash binds what I sign to what executes."
4. Click "Sign and pay". Show the order under Orders.

## 1:10 - 1:40 - The boundary
1. Ask: "Buy 6 Royal Kludge RK84 keyboards from DeskDepot."
2. Policy blocks it: quantity cap. Show the explain table: rule, limit, actual, pass/BLOCK.
3. One line: "The model happily proposed this. The server refused."

## 1:40 - 2:00 - Traces and audit (quick)
Open Traces: one run, its spans, tokens and latency. Open Audit: the blocked checkout is
recorded even though no order exists.

## 2:00 - 2:40 - MCP, from another agent
1. Codex (already configured): "Use countersign to find a keyboard and prepare a checkout."
2. Codex calls the MCP tools. Back in the browser: the Pending approvals panel shows the
   receipt. Sign it.
3. One line: "Same tools, same policy, same human gate - from a different agent."

## 2:40 - 3:20 - One interesting piece of code
`lib/approval/actions.ts`, `claimPendingAction`:
"Two clicks or two tabs can both pass a read-then-check. This is one atomic UPDATE ...
WHERE status='pending' AND payload_hash=... RETURNING *. The database picks the winner,
and the order has a unique idempotency key, so no double charge. The test fires two
concurrent claims and asserts exactly one order."
Then `lib/shop/orders.ts`, `approveCheckout`: "It re-runs policy against fresh state
before executing, because the budget may have changed since the request."

## 3:20 - 3:50 - The decision and close
"The important decision was to keep the model out of the authority path: it has no pay
tool, policy is server-side, and the human signs. Limitations: the merchant is simulated,
the code-mode interpreter is a capability layer, and rate limiting is per instance. With
more time I would add real merchant integrations and database-enforced audit immutability.
Thanks."

## Do not
- Name the token or paste it on screen (mint before recording; cut if shown).
- Blame the model or the API on camera. Cut a bad run and redo it.
- Exceed 5 minutes. The last line is the stop.
