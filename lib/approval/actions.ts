import { createHash } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "../db/client";
import { orderItems, orders, pendingActions } from "../db/schema";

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
  teamId: string,
  userId: string,
  payload: CheckoutPayload,
): Promise<PendingActionRow> {
  const db = getDb();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const [row] = await db
    .insert(pendingActions)
    .values({
      id: `pa_${nanoid(10)}`,
      teamId,
      userId,
      type: "checkout",
      payloadJson: payload,
      payloadHash: hashPayload(payload, userId, expiresAt.toISOString()),
      expiresAt,
    })
    .returning();
  return row;
}

export async function claimPendingAction(
  id: string,
  userId: string,
  hash: string,
): Promise<PendingActionRow | null> {
  const db = getDb();
  const rows = await db
    .update(pendingActions)
    .set({ status: "approved", decidedAt: new Date() })
    .where(
      and(
        eq(pendingActions.id, id),
        eq(pendingActions.userId, userId),
        eq(pendingActions.status, "pending"),
        eq(pendingActions.payloadHash, hash),
        gt(pendingActions.expiresAt, new Date()),
      ),
    )
    .returning();
  return rows[0] ?? null;
}

function isUniqueViolation(e: unknown): boolean {
  const code = (x: unknown) =>
    typeof x === "object" && x !== null ? (x as { code?: string }).code : undefined;
  return code(e) === "23505" || code((e as { cause?: unknown })?.cause) === "23505";
}

export async function executeApproved(pending: PendingActionRow): Promise<OrderRow> {
  const db = getDb();
  const payload = pending.payloadJson as CheckoutPayload;
  const expected = hashPayload(payload, pending.userId, pending.expiresAt.toISOString());
  if (expected !== pending.payloadHash) {
    await db
      .update(pendingActions)
      .set({ status: "rejected", decidedAt: new Date() })
      .where(eq(pendingActions.id, pending.id));
    throw new Error("approval payload integrity check failed");
  }
  try {
    const [order] = await db
      .insert(orders)
      .values({
        id: `ord_${nanoid(10)}`,
        teamId: pending.teamId,
        userId: pending.userId,
        pendingActionId: pending.id,
        subtotalMinor: payload.subtotalMinor,
        shippingMinor: payload.shippingMinor,
        discountMinor: payload.discountMinor,
        totalMinor: payload.totalMinor,
      })
      .returning();
    for (const it of payload.items) {
      await db.insert(orderItems).values({
        id: `oi_${nanoid(10)}`,
        orderId: order.id,
        offerId: it.offerId,
        name: it.name,
        merchant: it.merchant,
        qty: it.qty,
        unitPriceMinor: it.unitPriceMinor,
      });
    }
    await db.update(pendingActions).set({ status: "executed" }).where(eq(pendingActions.id, pending.id));
    return order;
  } catch (e) {
    if (isUniqueViolation(e)) {
      const [existing] = await db
        .select()
        .from(orders)
        .where(eq(orders.pendingActionId, pending.id))
        .limit(1);
      if (existing) return existing;
    }
    throw e;
  }
}
