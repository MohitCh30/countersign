import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeAll, describe, expect, it } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { makeDb } from "@/lib/db/client";
import { seedCatalog, seedTeamDefaults } from "@/lib/db/seed";
import { buildMcpServer } from "@/lib/mcp/server";

const team = `team_mcp_${Date.now()}`;

beforeAll(async () => {
  await seedCatalog(makeDb(process.env.DATABASE_URL!, "pg"));
  await seedTeamDefaults(makeDb(process.env.DATABASE_URL!, "pg"), team);
});

describe("MCP server", () => {
  it("lists and calls the shop tools over in-memory transport", async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = buildMcpServer(team, null);
    await server.connect(serverTransport);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);

    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name);
    expect(names).toContain("search_products");
    expect(names).toContain("request_checkout");
    expect(names).not.toContain("pay");

    const res = await client.callTool({ name: "search_products", arguments: { limit: 2 } });
    expect((res.content as { type: string }[])[0]).toMatchObject({ type: "text" });

    const blocked = await client.callTool({ name: "request_checkout", arguments: {} });
    expect(blocked.isError).toBe(true);
    expect(JSON.stringify(blocked.content)).toContain("personal token");

    await client.close();
    await server.close();
  });

  it("rejects unauthenticated HTTP requests", async () => {
    const req = new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
    });
    expect((await POST(req)).status).toBe(401);
  });

  it("answers an authenticated initialize over HTTP", async () => {
    const req = new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${process.env.MCP_DEMO_TOKEN}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("countersign-shop");
  });
});
