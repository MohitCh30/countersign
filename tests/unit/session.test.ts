import { describe, expect, it } from "vitest";
import { signSession, verifySession } from "@/lib/session";

const secret = "test-secret-0123456789abcdef";
const ctx = { userId: "u1", teamId: "t1", sessionId: "s1" };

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
