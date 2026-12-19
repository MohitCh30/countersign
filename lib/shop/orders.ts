import { and, desc, eq, gt, gte, sum } from "drizzle-orm";
import { nanoid } from "nanoid";
import { audit } from "../audit";
import {
  claimPendingAction,
  createPendingAction,
  hashPayload,
  type CheckoutPayload,
  type OrderRow,
  type PendingActionRow,
} from "../approval/actions";
import { getDb, teamTransaction, type Db } from "../db/client";
import { orderItems, orders, pendingActions, policyRules } from "../db/schema";
import { cartFingerprint, explain, type PolicyCheck } from "../policy/engine";
import { ruleValues, type CartLike } from "../policy/rules";
import type { Owner } from "../session";
import { recordSpans } from "../trace";
import { readCart } from "./cart";

export class PolicyBlocked extends Error {
  constructor(
    public code: string,
    public reason: string,
    public checks: PolicyCheck[] = [],
  ) {
    super(`${code}: ${reason}`);
    this.name = "PolicyBlocked";
  }
}

export class ApprovalConflict extends Error {
  constructor(message = "This approval is invalid, expired or already used.") {
    super(message);
  }
}

export type CheckoutSource = {
  actor?: "agent" | "mcp";
  runId?: string;
  budgetMinor?: number;
};

async function checkPolicy(db: Db, teamId: string, cart: CartLike, budgetMinor?: number) {
  const rows = await db.select().from(policyRules).where(eq(policyRules.teamId, teamId));
  const rules = rows.map((r) => ({ key: r.key, value: r.valueJson }));
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const [today] = await db.select({ spent: sum(orders.totalMinor) }).from(orders)
    .where(and(eq(orders.teamId, teamId), gte(orders.createdAt, startOfDay)));
  const windowMin = ruleValues.num(rules, "duplicate_window_minutes", 30);
  const since = new Date(Date.now() - windowMin * 60_000);
  const recent = await db
    .select({ orderId: orderItems.orderId, offerId: orderItems.offerId, qty: orderItems.qty })
    .from(orderItems).innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.teamId, teamId), gte(orders.createdAt, since)));
  const byOrder = new Map<string, typeof recent>();
  for (const line of recent) {
    const lines = byOrder.get(line.orderId);
    if (lines) lines.push(line);
    else byOrder.set(line.orderId, [line]);
  }
  const checks = explain("checkout", cart, rules, {
    todaySpendMinor: Number(today.spent ?? 0),
    recentOrderFingerprints: [...byOrder.values()].map(cartFingerprint),
  });
  if (budgetMinor !== undefined) {
    checks.push({
      rule: "delivered_budget", code: "BUDGET", pass: cart.totalMinor <= budgetMinor,
      detail: `Delivered total ${cart.totalMinor} <= ${budgetMinor} paise`,
    });
  }
  const failed = checks.find((c) => !c.pass);
  return failed ? new PolicyBlocked(failed.code, failed.detail, checks) : null;
}

export async function requestCheckout(
  teamId: string,
  userId: string,
  { actor = "agent", runId, budgetMinor }: CheckoutSource = {},
): Promise<PendingActionRow> {
  const result = await teamTransaction(teamId, async (db) => {
    const cart = await readCart(db, teamId);
    if (!cart.items.length) throw new Error("cart is empty");
    const blocked = await checkPolicy(db, teamId, cart, budgetMinor);
    if (blocked) {
      await audit({ teamId, actor, action: "checkout.request", outcome: "blocked",
        reason: blocked.message, metadata: { runId } }, db);
      return blocked;
    }
    const payload: CheckoutPayload = {
      cartId: cart.cartId,
      items: cart.items.map(({ offerId, name, merchant, category, qty, unitPriceMinor }) =>
        ({ offerId, name, merchant, category, qty, unitPriceMinor })),
      subtotalMinor: cart.subtotalMinor,
      shippingMinor: cart.shippingMinor,
      discountMinor: cart.discountMinor,
      totalMinor: cart.totalMinor,
    };
    const pending = await createPendingAction(db, teamId, userId, payload, runId);
    await audit({ teamId, actor, action: "approval.requested", outcome: "proposed",
      metadata: { runId, pendingId: pending.id, totalMinor: payload.totalMinor } }, db);
    return pending;
  });
  // Denials are decisions too. Commit the audit record before reporting the block.
  if (result instanceof PolicyBlocked) throw result;
  return result;
}

async function recordDecision(
  db: Db,
  pending: PendingActionRow,
  action: "approval.granted" | "approval.rejected" | "approval.recheck",
  orderId?: string,
  reason?: string,
) {
  const { id: pendingId, runId, teamId } = pending;
  const metadata = { pendingId, runId, orderId };
  await audit({ teamId, actor: action === "approval.recheck" ? "system" : "user",
    action, outcome: orderId ? "allowed" : "blocked", reason, metadata }, db);
  if (runId) {
    await recordSpans([{ runId, type: "approval", name: action,
      status: orderId ? "ok" : "blocked", outputSummary: JSON.stringify(metadata), error: reason }], db);
  }
}

export async function approveCheckout(id: string, owner: Owner, hash: string): Promise<OrderRow> {
  const { teamId, userId } = owner;
  const result = await teamTransaction(teamId, async (db) => {
    const claimed = await claimPendingAction(db, id, owner, hash);
    if (!claimed) {
      const [retry] = await db.select({ order: orders }).from(orders)
        .innerJoin(pendingActions, eq(orders.pendingActionId, pendingActions.id))
        .where(and(
          eq(pendingActions.id, id), eq(pendingActions.teamId, teamId),
          eq(pendingActions.userId, userId), eq(pendingActions.payloadHash, hash),
          eq(pendingActions.status, "executed"), eq(orders.teamId, teamId), eq(orders.userId, userId),
        ));
      if (retry) return retry.order;
      await audit({ teamId, actor: "user", action: "approval.claim", outcome: "blocked",
        reason: "invalid, expired or already used approval" }, db);
      return new ApprovalConflict();
    }
    const payload = claimed.payloadJson as CheckoutPayload;
    const expected = hashPayload(payload, userId, claimed.expiresAt.toISOString());
    const blocked = expected !== claimed.payloadHash
      ? new ApprovalConflict("Approval payload integrity check failed.")
      : await checkPolicy(db, teamId, {
          items: payload.items.map((i) => ({ ...i, lineTotalMinor: i.qty * i.unitPriceMinor })),
          totalMinor: payload.totalMinor,
        });
    if (blocked) {
      await db.update(pendingActions).set({ status: "rejected" }).where(eq(pendingActions.id, id));
      await recordDecision(db, claimed, "approval.recheck", undefined, blocked.message);
      return blocked;
    }

    const [order] = await db.insert(orders).values({
      id: `ord_${nanoid(10)}`, teamId, userId, pendingActionId: id,
      subtotalMinor: payload.subtotalMinor, shippingMinor: payload.shippingMinor,
      discountMinor: payload.discountMinor, totalMinor: payload.totalMinor, createdAt: new Date(),
    }).returning();
    await db.insert(orderItems).values(payload.items.map((item) => ({
      id: `oi_${nanoid(10)}`, orderId: order.id, offerId: item.offerId, name: item.name,
      merchant: item.merchant, qty: item.qty, unitPriceMinor: item.unitPriceMinor,
    })));
    await db.update(pendingActions).set({ status: "executed" }).where(eq(pendingActions.id, id));
    await recordDecision(db, claimed, "approval.granted", order.id);
    await audit({ teamId, actor: "system", action: "order.paid", outcome: "allowed",
      metadata: { runId: claimed.runId, pendingId: id, orderId: order.id, totalMinor: order.totalMinor } }, db);
    return order;
  });
  if (result instanceof Error) throw result;
  return result;
}

function openApproval({ teamId, userId }: Owner) {
  return and(eq(pendingActions.teamId, teamId), eq(pendingActions.userId, userId),
    eq(pendingActions.status, "pending"), gt(pendingActions.expiresAt, new Date()));
}

export async function rejectCheckout(id: string, owner: Owner): Promise<void> {
  await teamTransaction(owner.teamId, async (db) => {
    const [row] = await db.update(pendingActions).set({ status: "rejected", decidedAt: new Date() })
      .where(and(eq(pendingActions.id, id), openApproval(owner))).returning();
    if (!row) throw new ApprovalConflict();
    await recordDecision(db, row, "approval.rejected");
  });
}

export async function listPending(owner: Owner) {
  return getDb().select().from(pendingActions).where(openApproval(owner))
    .orderBy(desc(pendingActions.createdAt));
}

export async function getOrders(teamId: string) {
  return getDb().select().from(orders).where(eq(orders.teamId, teamId)).orderBy(desc(orders.createdAt));
}
