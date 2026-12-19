import { approveCheckout, rejectCheckout } from "@/lib/shop/orders";
import { listAudit } from "@/lib/audit";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { makeDb } from "@/lib/db/client";
import {
  claimPendingAction,
  createPendingAction,
  hashPayload,
  type CheckoutPayload,
} from "@/lib/approval/actions";
import { orderItems, orders, pendingActions } from "@/lib/db/schema";

const db = makeDb(process.env.DATABASE_URL!, "pg");
const team = `team_approval_${Date.now()}`;
const user = "user_approval";
const owner = { userId: user, teamId: team };

const payload: CheckoutPayload = {
  cartId: "cart_1",
  items: [{ offerId: "off_1", name: "Keyboard", merchant: "MegaMart", category: "accessories", qty: 1, unitPriceMinor: 450000 }],
  subtotalMinor: 450000,
  shippingMinor: 0,
  discountMinor: 0,
  totalMinor: 450000,
};

describe("approval", () => {
  it("claims exactly once under concurrency", async () => {
    const p = await createPendingAction(db, team, user, payload);
    const [a, b] = await Promise.all([
      claimPendingAction(db, p.id, owner, p.payloadHash),
      claimPendingAction(db, p.id, owner, p.payloadHash),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });

  it("rejects a wrong hash, a wrong user and an expired action", async () => {
    const p = await createPendingAction(db, team, user, payload);
    expect(await claimPendingAction(db, p.id, owner, "deadbeef")).toBeNull();
    expect(await claimPendingAction(db, p.id, { ...owner, userId: "someone_else" }, p.payloadHash)).toBeNull();

    const past = new Date(Date.now() - 60_000);
    const pastHash = hashPayload(p.payloadJson, user, past.toISOString());
    await db
      .update(pendingActions)
      .set({ expiresAt: past, payloadHash: pastHash })
      .where(eq(pendingActions.id, p.id));
    expect(await claimPendingAction(db, p.id, owner, pastHash)).toBeNull();
    await expect(rejectCheckout(p.id, owner)).rejects.toThrow(/expired/);
  });

  it("executes an approved action exactly once", async () => {
    const p = await createPendingAction(db, team, user, payload);
    const [first, second] = await Promise.all([
      approveCheckout(p.id, owner, p.payloadHash),
      approveCheckout(p.id, owner, p.payloadHash),
    ]);
    expect(first.id).toBe(second.id);
    await expect(approveCheckout(p.id, owner, "wrong")).rejects.toThrow(/invalid/);
    for (const other of [{ ...owner, userId: "other" }, { ...owner, teamId: "other" }]) {
      await expect(approveCheckout(p.id, other, p.payloadHash)).rejects.toThrow(/invalid/);
    }
    expect((await listAudit(team)).filter((e) => e.action === "order.paid")).toHaveLength(1);
    const rows = await db.select().from(orders).where(eq(orders.pendingActionId, p.id));
    expect(rows).toHaveLength(1);
  });

  it("refuses a payload modified after creation", async () => {
    const p = await createPendingAction(db, team, user, payload);
    const tampered = { ...payload, totalMinor: 1 };
    await db
      .update(pendingActions)
      .set({ payloadJson: tampered })
      .where(eq(pendingActions.id, p.id));
    await expect(approveCheckout(p.id, owner, p.payloadHash)).rejects.toThrow(/integrity/);
    const [current] = await db.select().from(pendingActions).where(eq(pendingActions.id, p.id));
    expect(current.status).toBe("rejected");
    const rows = await db.select().from(orders).where(eq(orders.pendingActionId, p.id));
    expect(rows).toHaveLength(0);
  });

  it("rolls back the claim, order, lines and success audit if the second line fails to persist", async () => {
    const teamId = team + "_rollback";
    // Deliberately violate the integer column after the order insert.
    const bad = { ...payload.items[0], offerId: "bad_item", qty: 1.5 };
    const p = await createPendingAction(db, teamId, user, { ...payload, items: [...payload.items, bad] });
    await expect(approveCheckout(p.id, { teamId, userId: user }, p.payloadHash)).rejects.toThrow(/order_items/);
    const [current] = await db.select().from(pendingActions).where(eq(pendingActions.id, p.id));
    expect(current).toMatchObject({ status: "pending", decidedAt: null });
    expect(await db.select().from(orders).where(eq(orders.pendingActionId, p.id))).toHaveLength(0);
    expect(await db.select().from(orderItems).where(eq(orderItems.offerId, bad.offerId))).toHaveLength(0);
    expect(await listAudit(teamId)).toHaveLength(0);
  });
});
