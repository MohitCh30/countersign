import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { runs, traces } from "@/lib/db/schema";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { ctx } = await getOrCreateSession(req);
  const runId = new URL(req.url).searchParams.get("runId");
  const db = getDb();
  const teamRuns = await db
    .select()
    .from(runs)
    .where(eq(runs.teamId, ctx.teamId))
    .orderBy(desc(runs.createdAt))
    .limit(20);
  if (!runId) return Response.json({ runs: teamRuns });
  const run = teamRuns.find((r) => r.id === runId);
  if (!run) return Response.json({ error: "not found" }, { status: 404 });
  const spans = await db
    .select()
    .from(traces)
    .where(eq(traces.runId, runId))
    .orderBy(asc(traces.id));
  return Response.json({ run, spans });
}
