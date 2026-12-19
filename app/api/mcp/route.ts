import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getConfig } from "@/lib/config";
import { buildMcpServer, ensureMcpTeam } from "@/lib/mcp/server";
import { ownerForMcpToken } from "@/lib/mcp/tokens";
import { rateLimit, tooMany } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

async function authenticate(req: Request) {
  const header = req.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  if (token === getConfig().mcpDemoToken) return { teamId: await ensureMcpTeam(), userId: null };
  return ownerForMcpToken(token);
}

export async function POST(req: Request) {
  const identity = await authenticate(req);
  if (!identity) return new Response("unauthorized", { status: 401 });
  const { teamId, userId } = identity;
  const limit = rateLimit(`mcp:${teamId}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfterMs);
  const server = buildMcpServer(teamId, userId);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(req);
}
