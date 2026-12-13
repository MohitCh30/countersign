import { and, desc, eq, gte } from "drizzle-orm";
import { audit } from "../audit";
import {
  claimPendingAction,
  createPendingAction,
  executeApproved,
  type CheckoutPayload,
  type OrderRow,
  type PendingActionRow,
} from "../approval/actions";
import { getDb } from "../db/client";
import { orderItems, orders, pendingActions, policyRules } from "../db/schema";
import { cartFingerprint, explain, type PolicyCheck } from "../policy/engine";
import { ruleValues, type PolicyRule } from "../policy/rules";
import { getCart } from "./cart";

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

async function loadRules(teamId: string): Promise<PolicyRule[]> {
  const rows = await getDb().select().from(policyRules).where(eq(policyRules.teamId, teamId));
  return rows.map((r) => ({ key: r.key, value: r.valueJson }));
}

async function policyContext(teamId: string, rules: PolicyRule[]) {
  const db = getDb();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const todays = await db
    .select()
    .from(orders)
    .where(and(eq(orders.teamId, teamId), gte(orders.createdAt, startOfDay)));
  const windowMin = ruleValues.num(rules, "duplicate_window_minutes", 30);
  const since = new Date(Date.now() - windowMin * 60_000);
  const recent = await db
    .select()
    .from(orders)
    .where(and(eq(orders.teamId, teamId), gte(orders.createdAt, since)));
  const recentOrderFingerprints: string[] = [];
  for (const o of recent) {
    const items = await db
      .select({ offerId: orderItems.offerId, qty: orderItems.qty })
      .from(orderItems)
      .where(eq(orderItems.orderId, o.id));
    recentOrderFingerprints.push(cartFingerprint(items));
  }
  return {
    todaySpendMinor: todays.reduce((s, o) => s + o.totalMinor, 0),
    recentOrderFingerprints,
  };
}

export async function requestCheckout(
  teamId: string,
  userId: string,
): Promise<PendingActionRow> {
  const cart = await getCart(teamId);
  if (cart.items.length === 0) throw new Error("cart is empty");
  const rules = await loadRules(teamId);
  const context = await policyContext(teamId, rules);
  const checks = explain("checkout", cart, rules, context);
  const failed = checks.find((c) => !c.pass);
  if (failed) {
    await audit({
      teamId,
      actor: "agent",
      action: "checkout.request",
      outcome: "blocked",
      reason: `${failed.code}: ${failed.detail}`,
    });
    throw new PolicyBlocked(failed.code, failed.detail, checks);
  }
  const payload: CheckoutPayload = {
    cartId: cart.cartId,
    items: cart.items.map((i) => ({
      offerId: i.offerId,
      name: i.name,
      merchant: i.merchant,
      category: i.category,
      qty: i.qty,
      unitPriceMinor: i.unitPriceMinor,
    })),
    subtotalMinor: cart.subtotalMinor,
    shippingMinor: cart.shippingMinor,
    discountMinor: cart.discountMinor,
    totalMinor: cart.totalMinor,
  };
  const pending = await createPendingAction(teamId, userId, payload);
  await audit({
    teamId,
    actor: "agent",
    action: "approval.requested",
    outcome: "proposed",
    metadata: { pendingId: pending.id, totalMinor: payload.totalMinor },
  });
  return pending;
}

export async function approveCheckout(
  id: string,
  userId: string,
  hash: string,
): Promise<OrderRow> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(pendingActions)
    .where(eq(pendingActions.id, id))
    .limit(1);
  const claimed = await claimPendingAction(id, userId, hash);
  if (!claimed) {
    const [existing] = await db
      .select()
      .from(orders)
      .where(eq(orders.pendingActionId, id))
      .limit(1);
    if (existing) return existing;
    if (row) {
      await audit({
        teamId: row.teamId,
        actor: "user",
        action: "approval.claim",
        outcome: "blocked",
        reason: "invalid, expired or already used approval",
      });
    }
    throw new Error("approval is invalid, expired or already used");
  }
  const rules = await loadRules(claimed.teamId);
  const context = await policyContext(claimed.teamId, rules);
  const payload = claimed.payloadJson as CheckoutPayload;
  const recheck = explain(
    "checkout",
    {
      items: payload.items.map((i) => ({
        offerId: i.offerId,
        merchant: i.merchant,
        category: i.category,
        qty: i.qty,
        unitPriceMinor: i.unitPriceMinor,
        lineTotalMinor: i.qty * i.unitPriceMinor,
      })),
      totalMinor: payload.totalMinor,
    },
    rules,
    context,
  );
  const failed = recheck.find((c) => !c.pass);
  if (failed) {
    await db
      .update(pendingActions)
      .set({ status: "rejected", decidedAt: new Date() })
      .where(eq(pendingActions.id, id));
    await audit({
      teamId: claimed.teamId,
      actor: "system",
      action: "approval.recheck",
      outcome: "blocked",
      reason: `${failed.code}: ${failed.detail}`,
    });
    throw new PolicyBlocked(failed.code, failed.detail, recheck);
  }
  let order;
  try {
    order = await executeApproved(claimed);
  } catch (e) {
    if (!/integrity/.test((e as Error).message)) {
      await db
        .update(pendingActions)
        .set({ status: "pending", decidedAt: null })
        .where(eq(pendingActions.id, id));
    }
    throw e;
  }
  await audit({
    teamId: claimed.teamId,
    actor: "user",
    action: "approval.granted",
    outcome: "allowed",
    metadata: { pendingId: id, orderId: order.id },
  });
  await audit({
    teamId: claimed.teamId,
    actor: "system",
    action: "order.paid",
    outcome: "allowed",
    metadata: { orderId: order.id, totalMinor: order.totalMinor },
  });
  return order;
}

export async function rejectCheckout(id: string, userId: string): Promise<void> {
  const db = getDb();
  const rows = await db
    .update(pendingActions)
    .set({ status: "rejected", decidedAt: new Date() })
    .where(and(eq(pendingActions.id, id), eq(pendingActions.userId, userId), eq(pendingActions.status, "pending")))
    .returning();
  if (rows[0]) {
    await audit({
      teamId: rows[0].teamId,
      actor: "user",
      action: "approval.rejected",
      outcome: "blocked",
      metadata: { pendingId: id },
    });
  }
}

export async function listPending(teamId: string) {
  return getDb()
    .select()
    .from(pendingActions)
    .where(and(eq(pendingActions.teamId, teamId), eq(pendingActions.status, "pending"), gte(pendingActions.expiresAt, new Date())))
    .orderBy(desc(pendingActions.createdAt));
}

export async function getOrders(teamId: string) {
  return getDb()
    .select()
    .from(orders)
    .where(eq(orders.teamId, teamId))
    .orderBy(desc(orders.createdAt));
}
