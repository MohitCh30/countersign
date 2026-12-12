import { listAudit } from "@/lib/audit";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { ctx } = await getOrCreateSession(req);
  return Response.json(await listAudit(ctx.teamId));
}
