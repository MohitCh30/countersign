import { afterEach, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";
import { trial, summary } from "@/evals/live";
import { tasks } from "@/evals/tasks";
import { getDb } from "@/lib/db/client";
import { seedCatalog } from "@/lib/db/seed";
import { traces } from "@/lib/db/schema";

afterEach(() => vi.unstubAllGlobals());

describe("evaluation with a simulated chat-completions provider", () => {
  it("runs the planner and agent, grades the saved receipt and accounts for both calls", async () => {
    await seedCatalog(getDb());
    let calls = 0;
    const mock = vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body));
      const header = { id: "completion", created: 1, model: "test-model" };
      const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
      if (!request.stream) {
        const content = JSON.stringify({ goal: "Buy a lamp", constraints: [], nextAction: "cart", rationale: "Selected" });
        return Response.json({ ...header, object: "chat.completion", usage, choices: [
          { index: 0, message: { role: "assistant", content }, finish_reason: "stop" },
        ] });
      }
      const step = calls++;
      const tool = step === 0
        ? { name: "build_cart", arguments: JSON.stringify({ items: [{ offerId: "off_desk-lamp_megamart", qty: 1 }] }) }
        : { name: "request_checkout", arguments: "{}" };
      const delta = step < 2
        ? { role: "assistant", tool_calls: [{ id: "call_" + step, type: "function", index: 0, function: tool }] }
        : { role: "assistant", content: "Review the receipt." };
      const chunks = [
        { choices: [{ delta, index: 0, finish_reason: null }] },
        { choices: [{ delta: {}, index: 0, finish_reason: step < 2 ? "tool_calls" : "stop" }] },
        { usage, choices: [] },
      ];
      const stream = chunks.map((chunk) =>
        "data: " + JSON.stringify({ ...header, object: "chat.completion.chunk", ...chunk }) + "\n\n").join("");
      return new Response(stream + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
    });
    vi.stubGlobal("fetch", mock);
    const row = await trial(tasks.find((t) => t.id === "buy-lamp")!);
    expect(mock).toHaveBeenCalledTimes(4);
    expect(row).toMatchObject({ pass: true, pending: 1, orders: 0, tokensIn: 40, tokensOut: 20 });
    const spans = await getDb().select().from(traces).where(inArray(traces.runId, row.runs));
    expect(spans.find((s) => s.name === "planner")).toMatchObject({ tokensIn: 10, tokensOut: 5 });
    expect(summary([{ ...row, latencyMs: 10 }, { ...row, pass: false, latencyMs: 20 }]))
      .toMatchObject({ trials: 2, passed: 1, medianMs: 15, p95Ms: 20, tokensPerSuccess: 120 });
    expect(summary([{ ...row, tokensIn: null }]).tokensPerSuccess).toBeNull();
  });
});
