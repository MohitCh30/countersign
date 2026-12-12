import { desc, eq } from "drizzle-orm";
import { getDb } from "./db/client";
import { auditEvents } from "./db/schema";

export type AuditOutcome = "allowed" | "blocked" | "proposed";

export type AuditInput = {
  teamId: string;
  actor: string;
  action: string;
  outcome: AuditOutcome;
  reason?: string;
  metadata?: Record<string, unknown>;
};

export async function audit(event: AuditInput): Promise<void> {
  await getDb()
    .insert(auditEvents)
    .values({
      teamId: event.teamId,
      actor: event.actor,
      action: event.action,
      outcome: event.outcome,
      reason: event.reason,
      metadata: event.metadata,
    });
}

export async function listAudit(teamId: string, limit = 50) {
  return getDb()
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.teamId, teamId))
    .orderBy(desc(auditEvents.id))
    .limit(Math.min(Math.max(limit, 1), 200));
}
