import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { POST as mcpPost } from "@/app/api/mcp/route";
import { POST as mintPost } from "@/app/api/mcp/token/route";
import { makeDb } from "@/lib/db/client";
import { mcpTokens } from "@/lib/db/schema";
import { hashToken, MAX_ACTIVE_TOKENS } from "@/lib/mcp/tokens";
import { GET as approvalsGet } from "@/app/api/approvals/route";
import { buildMcpServer } from "@/lib/mcp/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { seedCatalog } from "@/lib/db/seed";
import { productOffers } from "@/lib/db/schema";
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

  it("an MCP checkout made with a minted token is visible to the browser session", async () => {
    const { ctx, setCookie } = await getOrCreateSession(new Request("http://localhost/api/mcp/token"));
    const cookie = setCookie!.split(";")[0];
    await seedCatalog(makeDb(process.env.DATABASE_URL!, "pg"));
    const [offer] = await makeDb(process.env.DATABASE_URL!, "pg")
      .select()
      .from(productOffers)
      .limit(1);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = buildMcpServer(ctx.teamId);
    await server.connect(serverTransport);
    const client = new Client({ name: "codex-like", version: "1.0.0" });
    await client.connect(clientTransport);

    await client.callTool({ name: "build_cart", arguments: { items: [{ offerId: offer.id, qty: 1 }] } });
    const checkout = await client.callTool({ name: "request_checkout", arguments: {} });
    const pendingId = JSON.parse((checkout.content as { text: string }[])[0].text).pendingActionId;

    const list = (await (
      await approvalsGet(new Request("http://localhost/api/approvals", { headers: { cookie } }))
    ).json()) as { id: string }[];
    expect(list.some((p) => p.id === pendingId)).toBe(true);

    await client.close();
    await server.close();
  });
});
