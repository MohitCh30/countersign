import { teamPolicy } from "@/lib/agent/tools";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { ctx } = await getOrCreateSession(req);
  return Response.json(await teamPolicy(ctx.teamId));
}
