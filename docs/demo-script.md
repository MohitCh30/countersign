# Demo video script (2-5 minutes, face cam visible throughout)

Record at 1080p. Keep the face cam in a corner the whole time. Speak while you click.

## 0:00 - 0:25 - The problem
"LLM agents can now take actions, not just answer. The moment an agent can spend money,
every classic failure becomes a financial one: prompt injection becomes a refund, a
hallucinated tool becomes a charge. Countersign is a shopping agent built around one rule:
the model may propose, but it never holds authority."

## 0:25 - 1:25 - Happy path
1. Show the console. Ask: "Get me a mechanical keyboard under 5000 rupees."
2. Point at the streamed steps: searches, offers, the shortlist with prices.
3. Say "buy the Royal Kludge RK84 from DeskDepot".
4. When the approval card appears: "This card is rendered by the server from the pending
   action, not from the model's text. The model cannot change the amount here."
5. Approve. Show the order under Orders.

## 1:25 - 2:10 - The boundary
1. Ask: "buy six keyboards" -> policy block shown with a reason.
2. Ask: "buy the Dell 4K monitor" (over the per-item cap) -> blocked.
3. Open the Audit page: the blocked attempts are recorded even though no order exists.
4. One line: "The model happily proposed these. The server refused."

## 2:10 - 2:50 - One interesting piece of code
Open `lib/approval/actions.ts`. Walk through `claimPendingAction`: one atomic
`UPDATE ... WHERE status='pending' AND payload_hash=$3 AND expires_at > now() RETURNING *`.
"Two clicks, two tabs, or a retry can all race here. Only one can win the row, and the
order has a unique idempotency key, so there is no double charge. The tests fire two
concurrent claims and assert exactly one order."

## 2:50 - 3:30 - One technical decision
"Code mode runs in an AST interpreter instead of a sandbox. Workers has no `vm`, and a
sandbox is not a security boundary anyway. The model writes a small program, we parse it,
and only an allowlist of nodes runs against the Shop SDK - no imports, no globals, no
network. Every SDK call still passes policy, so the interpreter is defense in depth, not
the boundary."

## 3:30 - 4:00 - Close
"Limitations: the merchant and payments are simulated, and the interpreter is a capability
layer, not a general runtime. The repo has the README, the MCP endpoint at /api/mcp, traces
at /traces, and evals for the policy invariants. Thanks."
