import { desc, eq } from "drizzle-orm";
import type { AgentEvent } from "../agent/events";
import { runAgent, type RunAgentOptions } from "../agent/runner";
import { getDb } from "../db/client";
import { messages } from "../db/schema";
import type { Offer, ProductSummary } from "../shop/catalog";

export type ChatMessage = Pick<typeof messages.$inferSelect, "role" | "content">;

export async function historyMessages(sessionId: string): Promise<ChatMessage[]> {
  const rows = await getDb()
    .select({ role: messages.role, content: messages.content })
    .from(messages)
    .where(eq(messages.sessionId, sessionId))
    .orderBy(desc(messages.id))
    .limit(12);
  let remaining = 6000;
  const history: ChatMessage[] = [];
  for (const row of rows) {
    if (row.content.length > remaining) break;
    history.unshift(row);
    remaining -= row.content.length;
  }
  return history;
}

// Keep stable IDs and delivered prices for references like “the second one”, never review text.
function shortlist(event: AgentEvent): string | undefined {
  if (event.type !== "tool" || event.status !== "ok" || !Array.isArray(event.result)) return;
  if (event.name === "search_products") {
    return JSON.stringify((event.result as ProductSummary[]).map(({ name, id, bestOfferId, minPriceMinor }) =>
      ({ name, productId: id, offerId: bestOfferId, deliveredMinor: minPriceMinor })));
  }
  if (event.name === "get_offers") {
    return JSON.stringify((event.result as Offer[]).filter((o) => o.inStock).map((o) =>
      ({ productId: o.productId, offerId: o.id, merchant: o.merchant, deliveredMinor: o.priceMinor + o.shippingMinor })));
  }
}

export async function* runConversation(
  sessionId: string,
  opts: Omit<RunAgentOptions, "history">,
): AsyncGenerator<AgentEvent> {
  const history = await historyMessages(sessionId);
  const lists = new Map<string, string>();
  for await (const e of runAgent({ ...opts, history })) {
    const data = shortlist(e);
    if (data && e.type === "tool") lists.set(e.name, data);
    if (e.type === "done" && e.final !== "Stopped." && e.final.trim()) {
      const context = [...lists.values()].join("\n").slice(0, 2400);
      const content = e.final.slice(0, 3000) + (context ? "\nCatalogue data in display order:\n" + context : "");
      await getDb().insert(messages).values([
        { sessionId, role: "user", content: opts.input.slice(0, 2000) },
        { sessionId, role: "assistant", content },
      ]);
    }
    yield e;
  }
}
