import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Owner } from "../session";
import type { Db } from "../db/client";
import { orders, pendingActions } from "../db/schema";

export type CheckoutPayload = {
  cartId: string;
  items: {
    offerId: string;
    name: string;
    merchant: string;
    category: string;
    qty: number;
    unitPriceMinor: number;
  }[];
  subtotalMinor: number;
  shippingMinor: number;
  discountMinor: number;
  totalMinor: number;
};

export type PendingActionRow = typeof pendingActions.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function hashPayload(payload: unknown, userId: string, expiresAt: string): string {
  return createHash("sha256").update(stable({ payload, userId, expiresAt })).digest("hex");
}

export async function createPendingAction(
  db: Db,
  teamId: string,
  userId: string,
  payload: CheckoutPayload,
  runId?: string,
): Promise<PendingActionRow> {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const [row] = await db
    .insert(pendingActions)
    .values({
      id: `pa_${nanoid(10)}`,
      teamId,
      userId,
      runId,
      type: "checkout",
      payloadJson: payload,
      payloadHash: hashPayload(payload, userId, expiresAt.toISOString()),
      expiresAt,
    })
    .returning();
  return row;
}

export async function claimPendingAction(
  db: Db,
  id: string,
  { teamId, userId }: Owner,
  hash: string,
): Promise<PendingActionRow | null> {
  const rows = await db
    .update(pendingActions)
    .set({ status: "approved", decidedAt: new Date() })
    .where(
      and(
        eq(pendingActions.id, id),
        eq(pendingActions.teamId, teamId),
        eq(pendingActions.userId, userId),
        eq(pendingActions.status, "pending"),
        eq(pendingActions.payloadHash, hash),
        gt(pendingActions.expiresAt, new Date()),
      ),
    )
    .returning();
  return rows[0] ?? null;
}
