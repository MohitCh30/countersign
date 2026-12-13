import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/traces/route";
import { makeDb } from "@/lib/db/client";
import { runs, traces } from "@/lib/db/schema";
import { getOrCreateSession } from "@/lib/session";
import { recordSpans } from "@/lib/trace";

const db = makeDb(process.env.DATABASE_URL!, "pg");

describe("traces API", () => {
  it("returns runs and ordered spans for the visitor's team only", async () => {
    const first = new Request("http://localhost/api/traces");
    const { ctx, setCookie } = await getOrCreateSession(first);
    const db = makeDb(process.env.DATABASE_URL!, "pg");
    const runId = `run_test_${Date.now()}`;
    await db.insert(runs).values({ id: runId, teamId: ctx.teamId, goal: "test", status: "done", turns: 2 });
    await db.insert(traces).values({ runId, type: "tool", name: "search_products", latencyMs: 12 });
    await db.insert(traces).values({ runId, type: "llm", name: "planner", latencyMs: 30 });

    const cookie = setCookie!.split(";")[0];
    const list = await (await GET(new Request("http://localhost/api/traces", { headers: { cookie } }))).json();
    expect(list.runs.some((r: { id: string }) => r.id === runId)).toBe(true);

    const detail = await (
      await GET(new Request(`http://localhost/api/traces?runId=${runId}`, { headers: { cookie } }))
    ).json();
    expect(detail.run.id).toBe(runId);
    expect(detail.spans.map((s: { name: string }) => s.name)).toEqual(["search_products", "planner"]);
  });

  it("refuses another team's run", async () => {
    const { setCookie } = await getOrCreateSession(new Request("http://localhost/api/traces"));
    const cookie = setCookie!.split(";")[0];
    const res = await GET(new Request("http://localhost/api/traces?runId=run_not_mine", { headers: { cookie } }));
    expect(res.status).toBe(404);
  });

  it("persists batched spans", async () => {
    const runId = `run_span_${Date.now()}`;
    await recordSpans([
      { runId, type: "tool", name: "first" },
      { runId, type: "llm", name: "second", tokensIn: 5, tokensOut: 7 },
    ]);
    const rows = await db.select().from(traces).where(eq(traces.runId, runId));
    expect(rows.map((r) => r.name)).toEqual(["first", "second"]);
    expect(rows[1].tokensIn).toBe(5);
    expect(rows[1].tokensOut).toBe(7);
  });
});
