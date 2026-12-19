import { ScriptedModel, assistantMessage, functionCall, modelResponse } from "@openai/agents/testing";
import { describe, expect, it } from "vitest";
import { historyMessages, runConversation } from "@/lib/chat/history";
import { getDb } from "@/lib/db/client";
import { messages } from "@/lib/db/schema";
import { seedCatalog } from "@/lib/db/seed";
import { getOrCreateSession, resetSession } from "@/lib/session";
import { listPending } from "@/lib/shop/orders";

describe("chat history", () => {
  it("supplies the prior shortlist in order, keeps it local to this visitor and forgets it after reset", async () => {
    await seedCatalog(getDb());
    const { ctx } = await getOrCreateSession(new Request("http://localhost/"));
    const { teamId, userId, sessionId } = ctx;
    async function turn(input: string, model: ScriptedModel) {
      const events = [];
      for await (const e of runConversation(sessionId, { input, model, teamId, userId })) events.push(e);
      expect(events.at(-1)).toMatchObject({ type: "done" });
    }
    const question = "Show me offers for the RK84";
    await turn(question, new ScriptedModel([
      modelResponse([functionCall("get_offers", { productId: "prod_royal-kludge-84" }, { callId: "offers" })]),
      modelResponse([assistantMessage("DeskDepot first, then MegaMart.")]),
    ]));
    const followup = new ScriptedModel([
      modelResponse([functionCall("build_cart", {
        items: [{ offerId: "off_royal-kludge-84_megamart", qty: 1 }],
      }, { callId: "build" })]),
      modelResponse([functionCall("request_checkout", {}, { callId: "buy" })]),
      modelResponse([assistantMessage("Please review the pending checkout.")]),
    ]);
    await turn("Buy the second one", followup);
    const input = followup.calls[0].request.input;
    expect(input).toMatchObject([{ role: "user", content: [{ type: "input_text", text: question }] }, { role: "assistant" }, { role: "user" }]);
    expect(JSON.stringify(input)).toMatch(/off_royal-kludge-84_deskdepot.*off_royal-kludge-84_megamart.*Buy the second one/);
    expect((await listPending(ctx))[0].payloadJson).toMatchObject({
      items: [{ offerId: "off_royal-kludge-84_megamart" }], totalMinor: 464800,
    });
    expect(await historyMessages("some_other_session")).toEqual([]);
    await resetSession(teamId, sessionId);
    expect(await historyMessages(sessionId)).toEqual([]);
    expect(await listPending(ctx)).toEqual([]);
  });

  it("retains the newest complete messages within the text budget", async () => {
    const sessionId = `history_${Date.now()}`;
    await getDb().insert(messages).values([
      { sessionId, role: "user", content: "a".repeat(4000) },
      { sessionId, role: "assistant", content: "b".repeat(3000) },
      { sessionId, role: "user", content: "latest request" },
    ]);
    const history = await historyMessages(sessionId);
    expect(history).toHaveLength(2);
    expect(history.at(-1)?.content).toBe("latest request");
  });
});
