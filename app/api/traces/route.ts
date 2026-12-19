import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { runs, traces } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await getSession(req);
  const runId = new URL(req.url).searchParams.get("runId");
  const missing = () => Response.json({ error: "not found" }, { status: 404 });
  if (!ctx) return runId ? missing() : Response.json({ runs: [] });
  const db = getDb();
  const team = eq(runs.teamId, ctx.teamId);
  if (!runId) {
    const rows = await db.select().from(runs).where(team).orderBy(desc(runs.createdAt)).limit(20);
    return Response.json({ runs: rows });
  }
  const [run] = await db.select().from(runs).where(and(team, eq(runs.id, runId)));
  if (!run) return missing();
  const spans = await db
    .select()
    .from(traces)
    .where(eq(traces.runId, runId))
    .orderBy(asc(traces.id));
  return Response.json({ run, spans });
}
