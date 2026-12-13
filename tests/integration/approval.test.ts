import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { makeDb } from "@/lib/db/client";
import {
  claimPendingAction,
  createPendingAction,
  executeApproved,
  hashPayload,
  type CheckoutPayload,
} from "@/lib/approval/actions";
import { orders, pendingActions } from "@/lib/db/schema";

const db = makeDb(process.env.DATABASE_URL!, "pg");
const team = `team_approval_${Date.now()}`;
const user = "user_approval";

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
    const p = await createPendingAction(team, user, payload);
    const [a, b] = await Promise.all([
      claimPendingAction(p.id, user, p.payloadHash),
      claimPendingAction(p.id, user, p.payloadHash),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });

  it("rejects a wrong hash, a wrong user and an expired action", async () => {
    const p = await createPendingAction(team, user, payload);
    expect(await claimPendingAction(p.id, user, "deadbeef")).toBeNull();
    expect(await claimPendingAction(p.id, "someone_else", p.payloadHash)).toBeNull();

    const past = new Date(Date.now() - 60_000);
    const pastHash = hashPayload(p.payloadJson, user, past.toISOString());
    await db
      .update(pendingActions)
      .set({ expiresAt: past, payloadHash: pastHash })
      .where(eq(pendingActions.id, p.id));
    expect(await claimPendingAction(p.id, user, pastHash)).toBeNull();
  });

  it("executes an approved action exactly once", async () => {
    const p = await createPendingAction(team, user, payload);
    const claimed = await claimPendingAction(p.id, user, p.payloadHash);
    expect(claimed).not.toBeNull();
    const [first, second] = [await executeApproved(claimed!), await executeApproved(claimed!)];
    expect(first.id).toBe(second.id);
    const rows = await db.select().from(orders).where(eq(orders.pendingActionId, p.id));
    expect(rows).toHaveLength(1);
  });

  it("refuses a payload modified after creation", async () => {
    const p = await createPendingAction(team, user, payload);
    const tampered = { ...payload, totalMinor: 1 };
    await db
      .update(pendingActions)
      .set({ payloadJson: tampered })
      .where(eq(pendingActions.id, p.id));
    const claimed = await claimPendingAction(p.id, user, p.payloadHash);
    expect(claimed).not.toBeNull();
    await expect(executeApproved(claimed!)).rejects.toThrow(/integrity/);
    const rows = await db.select().from(orders).where(eq(orders.pendingActionId, p.id));
    expect(rows).toHaveLength(0);
  });
});
