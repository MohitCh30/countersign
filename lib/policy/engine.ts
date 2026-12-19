import { createHash } from "node:crypto";
import type { CartLike, PolicyContext, PolicyDecision, PolicyRule } from "./rules";
import { ruleValues } from "./rules";

export function combineOffers<T extends { offerId: string; qty: number }>(items: T[]): T[] {
  const byOffer = new Map<string, T>();
  for (const item of items) {
    const line = byOffer.get(item.offerId);
    if (line) line.qty += item.qty;
    else byOffer.set(item.offerId, { ...item });
  }
  return [...byOffer.values()];
}

export function cartFingerprint(items: { offerId: string; qty: number }[]): string {
  const canonical = combineOffers(items)
    .map((i) => `${i.offerId}:${i.qty}`)
    .sort()
    .join("|");
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export type PolicyCheck = { rule: string; code: string; pass: boolean; detail: string };

export function explain(
  kind: "cart" | "checkout",
  cart: CartLike,
  rules: PolicyRule[],
  context: PolicyContext,
): PolicyCheck[] {
  const checks: PolicyCheck[] = [];
  const qtyCap = ruleValues.num(rules, "qty_cap");
  const itemCap = ruleValues.num(rules, "per_item_cap_minor");
  const denylist = ruleValues.list(rules, "merchant_denylist");
  const categoryCaps = ruleValues.obj(rules, "category_caps");

  for (const item of combineOffers(cart.items)) {
    const spend = item.qty * item.unitPriceMinor;
    checks.push({ rule: "qty_cap", code: "QTY_CAP", pass: item.qty <= qtyCap, detail: `qty ${item.qty} <= ${qtyCap} (${item.offerId})` });
    checks.push({ rule: "per_item_cap_minor", code: "ITEM_CAP", pass: spend <= itemCap, detail: `${spend} <= ${itemCap} minor (${item.offerId})` });
    checks.push({ rule: "merchant_denylist", code: "MERCHANT_DENIED", pass: !denylist.includes(item.merchant), detail: `${item.merchant} not denied` });
  }

  for (const [category, cap] of Object.entries(categoryCaps)) {
    const spend = cart.items.filter((i) => i.category === category).reduce((s, i) => s + i.lineTotalMinor, 0);
    checks.push({ rule: `category_caps.${category}`, code: "CATEGORY_CAP", pass: spend <= cap, detail: `${spend} <= ${cap} minor` });
  }

  if (kind === "checkout") {
    const orderCap = ruleValues.num(rules, "order_cap_minor");
    checks.push({ rule: "order_cap_minor", code: "ORDER_CAP", pass: cart.totalMinor <= orderCap, detail: `${cart.totalMinor} <= ${orderCap} minor` });
    const dailyCap = ruleValues.num(rules, "daily_cap_minor");
    checks.push({ rule: "daily_cap_minor", code: "DAILY_CAP", pass: context.todaySpendMinor + cart.totalMinor <= dailyCap, detail: `${context.todaySpendMinor} + ${cart.totalMinor} <= ${dailyCap} minor` });
    const fingerprint = cartFingerprint(cart.items);
    checks.push({ rule: "duplicate_order_window", code: "DUPLICATE_ORDER", pass: !context.recentOrderFingerprints.includes(fingerprint), detail: `fingerprint ${fingerprint} not ordered recently` });
  }

  return checks;
}

export function evaluate(
  kind: "cart" | "checkout",
  cart: CartLike,
  rules: PolicyRule[],
  context: PolicyContext,
): PolicyDecision {
  const failed = explain(kind, cart, rules, context).find((c) => !c.pass);
  if (failed) return { allowed: false, code: failed.code, reason: failed.detail };
  return { allowed: true };
}
