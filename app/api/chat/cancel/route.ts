import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ runId: z.string().min(1).max(64).optional() });

export async function POST(req: Request) {
  const ctx = await getSession(req);
  if (!ctx) return Response.json({ cancelled: false });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  const db = getDb();
  let runId = parsed.data.runId;
  if (!runId) {
    const [latest] = await db
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.teamId, ctx.teamId), eq(runs.status, "running")))
      .orderBy(desc(runs.createdAt))
      .limit(1);
    runId = latest?.id;
  }
  if (!runId) return Response.json({ cancelled: false });
  const rows = await db
    .update(runs)
    .set({ status: "cancelled", cancelReason: "user_stop" })
    .where(and(eq(runs.id, runId), eq(runs.teamId, ctx.teamId), eq(runs.status, "running")))
    .returning();
  return Response.json({ cancelled: rows.length > 0 });
}
