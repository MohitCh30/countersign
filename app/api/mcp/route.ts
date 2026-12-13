import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getConfig } from "@/lib/config";
import { buildMcpServer, ensureMcpTeam } from "@/lib/mcp/server";
import { teamForMcpToken } from "@/lib/mcp/tokens";
import { rateLimit, tooMany } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

async function authenticate(req: Request): Promise<string | null> {
  const header = req.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  if (token === getConfig().mcpDemoToken) return ensureMcpTeam();
  return teamForMcpToken(token);
}

export async function POST(req: Request) {
  const teamId = await authenticate(req);
  if (!teamId) return new Response("unauthorized", { status: 401 });
  const limit = rateLimit(`mcp:${teamId}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfterMs);
  const server = buildMcpServer(teamId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
