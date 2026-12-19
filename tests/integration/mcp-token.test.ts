import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POST as mcpPost } from "@/app/api/mcp/route";
import { POST as mintPost } from "@/app/api/mcp/token/route";
import { makeDb } from "@/lib/db/client";
import { mcpTokens } from "@/lib/db/schema";
import { hashToken, MAX_ACTIVE_TOKENS } from "@/lib/mcp/tokens";
import { GET as approvalsGet } from "@/app/api/approvals/route";
import { POST as decide } from "@/app/api/approvals/[id]/route";
import { getOrders } from "@/lib/shop/orders";
import { listAudit } from "@/lib/audit";
import { seedCatalog } from "@/lib/db/seed";
import { getOrCreateSession } from "@/lib/session";

const init = (token: string) =>
  new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    }),
  });

async function mintForFreshSession() {
  const { setCookie } = await getOrCreateSession(new Request("http://localhost/api/mcp/token"));
  const res = await mintPost(
    new Request("http://localhost/api/mcp/token", {
      method: "POST",
      headers: { cookie: setCookie!.split(";")[0] },
    }),
  );
  return (await res.json()) as { token: string; url: string; expiresAt: string };
}

describe("MCP tokens", () => {
  it("mints a token that authenticates MCP for the visitor's team", async () => {
    const { token, url } = await mintForFreshSession();
    expect(url).toContain("/api/mcp");
    expect((await mcpPost(init(token))).status).toBe(200);
  });

  it("caps active tokens per team and prunes expired ones", async () => {
    const db = makeDb(process.env.DATABASE_URL!, "pg");
    const { setCookie } = await getOrCreateSession(new Request("http://localhost/api/mcp/token"));
    const cookie = setCookie!.split(";")[0];
    const mint = async () =>
      (await (
        await mintPost(new Request("http://localhost/api/mcp/token", { method: "POST", headers: { cookie } }))
      ).json()) as { token: string };
    let last = "";
    for (let i = 0; i < MAX_ACTIVE_TOKENS + 2; i++) last = (await mint()).token;
    const [row] = await db
      .select()
      .from(mcpTokens)
      .where(eq(mcpTokens.tokenHash, hashToken(last)))
      .limit(1);
    expect(await db.select().from(mcpTokens).where(eq(mcpTokens.teamId, row.teamId))).toHaveLength(
      MAX_ACTIVE_TOKENS,
    );
    await db
      .update(mcpTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(mcpTokens.teamId, row.teamId));
    await mint();
    expect(await db.select().from(mcpTokens).where(eq(mcpTokens.teamId, row.teamId))).toHaveLength(1);
  });

  it("rejects expired and bogus tokens", async () => {
    const { token } = await mintForFreshSession();
    expect((await mcpPost(init("mcp_nope"))).status).toBe(401);
    await makeDb(process.env.DATABASE_URL!, "pg")
      .update(mcpTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(mcpTokens.tokenHash, hashToken(token)));
    expect((await mcpPost(init(token))).status).toBe(401);
  });

  it("lets only the minting visitor approve or reject HTTP checkouts from a fresh Connect page", async () => {
    await seedCatalog(makeDb(process.env.DATABASE_URL!, "pg"));
    const minted = await mintPost(new Request("http://localhost/api/mcp/token", { method: "POST" }));
    expect(minted.status).toBe(200);
    const cookie = minted.headers.get("set-cookie")!.split(";")[0];
    const { token } = await minted.json();
    const { ctx } = await getOrCreateSession(new Request("http://localhost", { headers: { cookie } }));
    const stranger = (await getOrCreateSession(new Request("http://localhost"))).setCookie!.split(";")[0];
    const receipts = async (session = cookie) => {
      const r = await approvalsGet(new Request("http://localhost/api/approvals", { headers: { cookie: session } }));
      return r.json() as Promise<{ id: string; payloadHash: string }[]>;
    };
    const call = async (name: string, args: unknown) => {
      const req = new Request("http://localhost/api/mcp", {
        method: "POST", headers: init(token).headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }),
      });
      const res = await mcpPost(req);
      expect(res.status).toBe(200);
      const { result } = await res.json();
      expect(result.isError).toBeFalsy();
      return JSON.parse(result.content[0].text);
    };
    const request = async () => {
      const { pendingActionId: id } = await call("request_checkout", {});
      const [receipt] = await receipts();
      expect(receipt.id).toBe(id);
      return (decision: "approve" | "reject", session = cookie) =>
        decide(new Request(`http://localhost/api/approvals/${id}`, {
          method: "POST", headers: { cookie: session },
          body: JSON.stringify({ decision, payloadHash: receipt.payloadHash }),
        }), { params: Promise.resolve({ id }) });
    };
    await call("build_cart", { items: [{ offerId: "off_desk-lamp_megamart", qty: 1 }] });
    const first = await request();
    expect(await receipts(stranger)).toEqual([]);
    expect((await first("reject", stranger)).status).toBe(409);
    expect((await first("approve", stranger)).status).toBe(409);
    expect((await first("reject")).status).toBe(200);
    expect((await first("reject")).status).toBe(409);
    expect(await receipts()).toEqual([]);
    const second = await request();
    const order = await second("approve");
    expect(order.status).toBe(200);
    expect(await order.json()).toMatchObject({ teamId: ctx.teamId, userId: ctx.userId });
    expect((await second("approve")).status).toBe(200);
    expect((await second("approve", stranger)).status).toBe(409);
    expect(await receipts()).toEqual([]);
    expect(await getOrders(ctx.teamId)).toHaveLength(1);
    expect(await listAudit(ctx.teamId)).toContainEqual(expect.objectContaining({
      actor: "mcp", action: "approval.requested",
    }));
  });
});
