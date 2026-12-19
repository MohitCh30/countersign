import { z } from "zod";
import { runConversation } from "@/lib/chat/history";
import { sseResponse } from "@/lib/agent/sse";
import { rateLimit, tooMany } from "@/lib/rate-limit";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ message: z.string().trim().min(1).max(2000) });

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  const { ctx, setCookie } = await getOrCreateSession(req);
  const limit = rateLimit(`chat:${ctx.sessionId}`, 10, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfterMs);
  const events = runConversation(ctx.sessionId, {
    teamId: ctx.teamId,
    userId: ctx.userId,
    input: parsed.data.message,
    signal: req.signal,
  });
  return sseResponse(events, { cookie: setCookie });
}
