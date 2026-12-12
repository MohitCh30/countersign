import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { dispatch } from "../agent/tools";
import { getDb } from "../db/client";
import { teams } from "../db/schema";
import { seedTeamDefaults } from "../db/seed";

export const MCP_TEAM_ID = "team_mcp_demo";
const MCP_USER_ID = "mcp_client";

export async function ensureMcpTeam(): Promise<string> {
  await getDb().insert(teams).values({ id: MCP_TEAM_ID, name: "MCP demo" }).onConflictDoNothing();
  await seedTeamDefaults(getDb(), MCP_TEAM_ID);
  return MCP_TEAM_ID;
}

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });

export function buildMcpServer(teamId: string): McpServer {
  const server = new McpServer({ name: "countersign-shop", version: "1.0.0" });
  const call = (name: string, args: unknown) => dispatch(teamId, MCP_USER_ID, name, args);

  server.registerTool(
    "search_products",
    {
      description: "Search the product catalog by text, category or maximum price.",
      inputSchema: {
        query: z.string().max(80).optional(),
        category: z.string().max(40).optional(),
        maxPriceRupees: z.number().positive().max(1_000_000).optional(),
        limit: z.number().int().min(1).max(10).optional(),
      },
    },
    async (args) => text(await call("search_products", args)),
  );

  server.registerTool(
    "get_offers",
    {
      description: "List merchant offers for one product id.",
      inputSchema: { productId: z.string().min(1).max(64) },
    },
    async (args) => text(await call("get_offers", args)),
  );

  server.registerTool(
    "get_reviews",
    {
      description: "Read reviews for one product id.",
      inputSchema: { productId: z.string().min(1).max(64), limit: z.number().int().min(1).max(5).optional() },
    },
    async (args) => text(await call("get_reviews", args)),
  );

  server.registerTool(
    "get_cart",
    { description: "Read the current cart with server-computed totals.", inputSchema: {} },
    async () => text(await call("get_cart", {})),
  );

  server.registerTool(
    "build_cart",
    {
      description: "Replace the cart with offer ids and quantities.",
      inputSchema: {
        items: z
          .array(z.object({ offerId: z.string().min(1).max(64), qty: z.number().int().min(1).max(999) }))
          .min(1)
          .max(10),
      },
    },
    async (args) => text(await call("build_cart", args)),
  );

  server.registerTool(
    "apply_coupon",
    { description: "Apply a coupon code.", inputSchema: { code: z.string().min(1).max(20) } },
    async (args) => text(await call("apply_coupon", args)),
  );

  server.registerTool(
    "request_checkout",
    {
      description: "Create a pending checkout that a human must approve. Does not pay.",
      inputSchema: {},
    },
    async () => text(await call("request_checkout", {})),
  );

  return server;
}
