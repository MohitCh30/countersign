import { getOrCreateSession, resetSession } from "@/lib/session";

export async function GET(req: Request) {
  const { ctx, setCookie } = await getOrCreateSession(req);
  const res = Response.json({ userId: ctx.userId, teamId: ctx.teamId });
  if (setCookie) res.headers.append("set-cookie", setCookie);
  return res;
}

export async function POST(req: Request) {
  const { ctx, setCookie } = await getOrCreateSession(req);
  await resetSession(ctx.teamId, ctx.sessionId);
  const res = Response.json({ reset: true, teamId: ctx.teamId });
  if (setCookie) res.headers.append("set-cookie", setCookie);
  return res;
}
