import { describe, expect, it, vi } from "vitest";
import { GET as poll } from "@/app/api/approvals/route";
import { getDb } from "@/lib/db/client";
import { getOrCreateSession, getSession, signSession } from "@/lib/session";

const req = (cookie?: string) =>
  new Request("http://localhost/api/session", { headers: cookie ? { cookie } : {} });

describe("getOrCreateSession", () => {
  it("isolates visitors without a cookie", async () => {
    const a = await getOrCreateSession(req());
    const b = await getOrCreateSession(req());
    expect(a.ctx.userId).not.toBe(b.ctx.userId);
    expect(a.setCookie).toBeTruthy();
  });

  it("reuses a valid cookie", async () => {
    const a = await getOrCreateSession(req());
    const cookie = a.setCookie!.split(";")[0];
    const b = await getOrCreateSession(req(cookie));
    expect(b.ctx.userId).toBe(a.ctx.userId);
    expect(b.setCookie).toBeUndefined();
  });

  it("does not allocate teams or sessions on anonymous polls", async () => {
    const db = getDb();
    const insert = vi.spyOn(db, "insert");
    const transaction = vi.spyOn(db, "transaction");
    try {
      for (let i = 0; i < 3; i++) expect(await (await poll(req())).json()).toEqual([]);
      expect(insert).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("requires the signed team and user to match the session row", async () => {
    const { ctx } = await getOrCreateSession(req());
    const mismatched = await signSession({ ...ctx, teamId: "another_team" }, process.env.SESSION_SECRET!);
    expect(await getSession(req("cs_session=" + mismatched))).toBeNull();
  });
});
