import { DEFAULT_POLICY_RULES } from "@/lib/db/seed";
import { teamPolicy } from "@/lib/agent/tools";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await getSession(req);
  if (!ctx) return Response.json(DEFAULT_POLICY_RULES.map(([key, value]) => ({ key, value })));
  return Response.json(await teamPolicy(ctx.teamId));
}
