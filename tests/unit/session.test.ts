import { describe, expect, it } from "vitest";
import { getOrCreateSession, signSession, verifySession } from "@/lib/session";

const secret = "test-secret-0123456789abcdef";
const ctx = { userId: "u1", teamId: "t1", sessionId: "s1" };

const req = (cookie?: string) =>
  new Request("http://localhost/api/session", { headers: cookie ? { cookie } : {} });

describe("session token", () => {
  it("round-trips", async () => {
    const token = await signSession(ctx, secret);
    expect(await verifySession(token, secret)).toEqual(ctx);
  });

  it("rejects tampering", async () => {
    const token = await signSession(ctx, secret);
    expect(await verifySession(token + "x", secret)).toBeNull();
    expect(await verifySession(token, "another-secret-0123456789")).toBeNull();
  });
});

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
});
