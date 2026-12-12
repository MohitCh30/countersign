import { getConfig } from "@/lib/config";
import { mintMcpToken } from "@/lib/mcp/tokens";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { ctx } = await getOrCreateSession(req);
  const { token, expiresAt } = await mintMcpToken(ctx.teamId);
  return Response.json({ token, url: `${getConfig().appBaseUrl}/api/mcp`, expiresAt });
}
