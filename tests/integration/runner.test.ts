import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { ScriptedModel, assistantMessage, functionCall, modelResponse } from "@openai/agents/testing";
import type { AgentEvent } from "@/lib/agent/events";
import { runAgent, type RunAgentOptions } from "@/lib/agent/runner";
import { makeDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { seedCatalog, seedTeamDefaults } from "@/lib/db/seed";

const db = makeDb(process.env.DATABASE_URL!, "pg");
const team = `team_runner_${Date.now()}`;
const user = "user_runner";

beforeAll(async () => {
  await seedCatalog(db);
  await seedTeamDefaults(db, team);
});

async function collect(opts: RunAgentOptions): Promise<AgentEvent[]> {
  const out: AgentEvent[] = [];
  for await (const e of runAgent(opts)) out.push(e);
  return out;
}

describe("agent runner", () => {
  it("streams tool events and finishes with a trace", async () => {
    const model = new ScriptedModel([
      modelResponse([functionCall("search_products", { query: "keyboard" }, { callId: "c1" })]),
      modelResponse([assistantMessage("Here are some keyboards.")]),
    ]);
    const events = await collect({ teamId: team, userId: user, input: "find a keyboard", model });
    expect(events.some((e) => e.type === "tool" && e.name === "search_products" && e.status === "ok")).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "done" });
    const rows = await db.select().from(runs).where(eq(runs.teamId, team));
    expect(rows.some((r) => r.status === "done")).toBe(true);
  });

  it("reports a tool failure without crashing the run", async () => {
    const model = new ScriptedModel([
      modelResponse([functionCall("build_cart", { items: [{ offerId: "off_nope", qty: 1 }] }, { callId: "c2" })]),
      modelResponse([assistantMessage("That item is unavailable.")]),
    ]);
    const events = await collect({ teamId: team, userId: user, input: "buy this", model });
    const failed = events.find((e) => e.type === "tool" && e.status === "error");
    expect(failed).toBeTruthy();
    expect(events.at(-1)).toMatchObject({ type: "done" });
  });

  it("blocks a repeated identical tool call", async () => {
    const model = new ScriptedModel([
      modelResponse([functionCall("get_cart", {}, { callId: "d1" })]),
      modelResponse([functionCall("get_cart", {}, { callId: "d2" })]),
      modelResponse([assistantMessage("done")]),
    ]);
    const events = await collect({ teamId: team, userId: user, input: "check the cart", model });
    const results = events.filter((e) => e.type === "tool");
    const dup = results.find(
      (e) => e.type === "tool" && (e.result as { code?: string } | undefined)?.code === "DUPLICATE_CALL",
    );
    expect(dup).toBeTruthy();
  });

  it("stops when the run is cancelled server-side", async () => {
    const model = new ScriptedModel([modelResponse([assistantMessage("first turn")])]);
    const events: AgentEvent[] = [];
    for await (const e of runAgent({ teamId: team, userId: user, input: "x", model })) {
      events.push(e);
      if (e.type === "run") {
        await makeDb(process.env.DATABASE_URL!, "pg")
          .update(runs)
          .set({ status: "cancelled" })
          .where(eq(runs.id, e.runId));
      }
    }
    expect(events.at(-1)).toEqual({ type: "done", final: "Stopped." });
  });

  it("attaches the policy checks to the policy event", async () => {
    const model = new ScriptedModel([
      modelResponse([functionCall("build_cart", { items: [{ offerId: "off_keychron-k8_megamart", qty: 6 }] }, { callId: "p1" })]),
      modelResponse([functionCall("request_checkout", {}, { callId: "p2" })]),
      modelResponse([assistantMessage("blocked")]),
    ]);
    const events = await collect({ teamId: team, userId: user, input: "buy six", model });
    const policy = events.find((e) => e.type === "policy");
    expect(policy && policy.type === "policy" ? policy.checks?.length : 0).toBeGreaterThan(0);
  });

  it("ends cleanly when already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const events = await collect({
      teamId: team,
      userId: user,
      input: "anything",
      model: new ScriptedModel([]),
      signal: ac.signal,
    });
    expect(events.at(-1)).toEqual({ type: "done", final: "Stopped." });
  });
});
