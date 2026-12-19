# Countersign demo walkthrough

Allow three to four minutes. Show the current build and a fresh demo session. Keep credentials, shell history and private messages off screen. If recording for the original assignment, keep the face camera visible.

## 0:00–0:35 · The decision

“Countersign lets an agent prepare a purchase while a human controls the final decision. This is a simulated store. No payment provider is connected.”

Show the Console and Policy pages. Point out the five-unit cap and the daily budget.

## 0:35–1:25 · A follow-up and an approval

Ask “Compare the two RK84 offers, cheapest delivered first.” The seeded offers are ₹4,499 from DeskDepot and ₹4,648 including shipping from MegaMart. Check what the model actually shows before asking “Buy the second one.”

Review the merchant, quantity, delivered total and expiry. Explain that the browser reads a stored receipt from the server. Select **Approve demo order** and open Orders. Compare the result with the receipt.

## 1:25–2:00 · A blocked request

Ask “Buy six LED desk lamps from MegaMart and prepare checkout.” Show the quantity decision in Audit if checkout is attempted. A model may ask for clarification first. Distinguish a model declining to act from a server policy refusal.

Show Traces and select the earlier checkout. Explain which model usage the provider reported, which tools ran and how the approval links to the order. A missing usage field means the count is unknown.

## 2:00–2:45 · A second client

Before recording, mint a personal token on Connect and configure your MCP client. Stay in the browser that issued the token. Use a different product from the previous order, such as one desk lamp, to avoid the duplicate-order rule.

Ask the client to prepare a checkout. Show the single receipt in the browser. Select **Reject**, refresh and check that no additional order exists. The shared demo token cannot request human approval.

## 2:45–3:45 · The failure worth explaining

Open [the approval service](../lib/shop/orders.ts) and [the transaction helper](../lib/db/client.ts).

“Retrying the same receipt and approving two different receipts are different problems. A unique receipt key prevents duplicate orders. The team lock makes each final policy decision see the previous committed spend. A failed line insert rolls the transaction back.”

Point to the [rollback test](../tests/integration/approval.test.ts), [budget test](../tests/integration/checkout.test.ts) and [MCP handoff test](../tests/integration/mcp-token.test.ts). Only present model metrics obtained from a real run.
