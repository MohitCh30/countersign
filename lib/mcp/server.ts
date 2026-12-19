import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { argsSchemas, dispatch, toolDescriptions, TOOL_NAMES } from "../agent/tools";
import { PolicyBlocked } from "../shop/orders";
import { getDb } from "../db/client";
import { teams } from "../db/schema";
import { seedTeamDefaults } from "../db/seed";

export const MCP_TEAM_ID = "team_mcp_demo";

export async function ensureMcpTeam(): Promise<string> {
  await getDb().insert(teams).values({ id: MCP_TEAM_ID, name: "MCP demo" }).onConflictDoNothing();
  await seedTeamDefaults(getDb(), MCP_TEAM_ID);
  return MCP_TEAM_ID;
}

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });

export function buildMcpServer(teamId: string, userId: string | null): McpServer {
  const server = new McpServer({ name: "countersign-shop", version: "1.0.0" });
  const call = async (name: string, args: unknown) => {
    if (name === "request_checkout" && !userId) {
      throw new Error("Mint a personal token on Connect so a browser user can decide this checkout.");
    }
    try {
      return await dispatch(teamId, userId ?? "mcp_client", name, args, { actor: "mcp" });
    } catch (error) {
      if (error instanceof PolicyBlocked) throw error;
      throw new Error("Shop tool failed. Check the arguments and retry.");
    }
  };

  for (const name of TOOL_NAMES) {
    server.registerTool(
      name,
      { description: toolDescriptions[name], inputSchema: argsSchemas[name].shape },
      async (args: unknown) => text(await call(name, args)),
    );
  }

  return server;
}
