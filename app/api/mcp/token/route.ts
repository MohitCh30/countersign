import { getConfig } from "@/lib/config";
import { mintMcpToken } from "@/lib/mcp/tokens";
import { rateLimit, tooMany } from "@/lib/rate-limit";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { ctx, setCookie } = await getOrCreateSession(req);
  const limit = rateLimit(`mint:${ctx.sessionId}`, 10, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfterMs);
  const { token, expiresAt } = await mintMcpToken(ctx);
  const res = Response.json({ token, url: `${getConfig().appBaseUrl}/api/mcp`, expiresAt });
  res.headers.set("Cache-Control", "no-store");
  if (setCookie) res.headers.set("Set-Cookie", setCookie);
  return res;
}
