import { z } from "zod";
import type { AgentEvent } from "@/lib/agent/events";
import { runAgent } from "@/lib/agent/runner";
import { appendMessage, historyTranscript } from "@/lib/chat/history";
import { sseResponse } from "@/lib/agent/sse";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ message: z.string().min(1).max(2000) });

export async function POST(req: Request) {
  const { ctx, setCookie } = await getOrCreateSession(req);
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  const history = await historyTranscript(ctx.sessionId);
  await appendMessage(ctx.sessionId, "user", parsed.data.message);
  const events = runAgent({
    teamId: ctx.teamId,
    userId: ctx.userId,
    input: parsed.data.message,
    history,
    signal: req.signal,
  });

  async function* persist(): AsyncGenerator<AgentEvent> {
    let final = "";
    for await (const e of events) {
      if (e.type === "done") final = e.final;
      yield e;
    }
    if (final && final !== "Stopped.") await appendMessage(ctx.sessionId, "assistant", final);
  }

  return sseResponse(persist(), { cookie: setCookie });
}
