import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/chat/cancel/route";
import { makeDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { getOrCreateSession } from "@/lib/session";

describe("cancel API", () => {
  it("cancels only my running run", async () => {
    const { ctx, setCookie } = await getOrCreateSession(new Request("http://localhost/api/chat/cancel"));
    const db = makeDb(process.env.DATABASE_URL!, "pg");
    const mine = `run_mine_${Date.now()}`;
    const other = `run_other_${Date.now()}`;
    await db.insert(runs).values({ id: mine, teamId: ctx.teamId, goal: "x" });
    await db.insert(runs).values({ id: other, teamId: "team_somebody_else", goal: "x" });
    const cookie = setCookie!.split(";")[0];
    const call = (runId: string) =>
      POST(
        new Request("http://localhost/api/chat/cancel", {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({ runId }),
        }),
      );
    expect(await (await call(mine)).json()).toEqual({ cancelled: true });
    expect(await (await call(other)).json()).toEqual({ cancelled: false });
  });

  it("cancels the latest running run when no id is given", async () => {
    const { ctx, setCookie } = await getOrCreateSession(new Request("http://localhost/api/chat/cancel"));
    const db = makeDb(process.env.DATABASE_URL!, "pg");
    const oldRun = `run_old_${Date.now()}`;
    const latestRun = `run_latest_${Date.now()}`;
    await db.insert(runs).values({ id: oldRun, teamId: ctx.teamId, goal: "x", status: "running", createdAt: new Date(Date.now() - 60_000) });
    await db.insert(runs).values({ id: latestRun, teamId: ctx.teamId, goal: "x", status: "running" });
    const res = await POST(
      new Request("http://localhost/api/chat/cancel", {
        method: "POST",
        headers: { cookie: setCookie!.split(";")[0], "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(await res.json()).toEqual({ cancelled: true });
    const rows = await db.select().from(runs);
    expect(rows.find((r) => r.id === latestRun)?.status).toBe("cancelled");
    expect(rows.find((r) => r.id === oldRun)?.status).toBe("running");
  });
});
