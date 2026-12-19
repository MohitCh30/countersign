import { describe, expect, it } from "vitest";
import { cartFingerprint, evaluate, explain } from "@/lib/policy/engine";
import type { CartLike, PolicyRule } from "@/lib/policy/rules";
import { DEFAULT_POLICY_RULES } from "@/lib/db/seed";

const rules: PolicyRule[] = DEFAULT_POLICY_RULES.map(([key, value]) => ({ key, value }));
const ctx = { todaySpendMinor: 0, recentOrderFingerprints: [] as string[] };

const cart = (over: Partial<CartLike["items"][number]> = {}, totalMinor = 100000): CartLike => ({
  items: [
    {
      offerId: "off_1",
      merchant: "MegaMart",
      category: "accessories",
      qty: 1,
      unitPriceMinor: 100000,
      lineTotalMinor: 100000,
      ...over,
    },
  ],
  totalMinor,
});

describe("policy", () => {
  it("allows a normal cart", () => {
    expect(evaluate("checkout", cart(), rules, ctx)).toEqual({ allowed: true });
  });

  it("blocks over the order cap", () => {
    expect(evaluate("checkout", cart({}, 2_600_000), rules, ctx)).toMatchObject({
      allowed: false,
      code: "ORDER_CAP",
    });
  });

  it("blocks over the quantity cap", () => {
    expect(evaluate("checkout", cart({ qty: 6 }), rules, ctx)).toMatchObject({ code: "QTY_CAP" });
  });

  it("checks the combined quantity and fingerprint for a split offer in an older receipt", () => {
    const single = cart({ qty: 6 });
    const line = cart({ qty: 3 }).items[0];
    const split = { ...single, items: [line, line] };
    expect(evaluate("checkout", split, rules, ctx)).toMatchObject({ code: "QTY_CAP" });
    expect(cartFingerprint(split.items)).toBe(cartFingerprint(single.items));
    expect(line.qty).toBe(3);
  });

  it("blocks a denied merchant", () => {
    expect(evaluate("checkout", cart({ merchant: "ShadyDeals" }), rules, ctx)).toMatchObject({
      code: "MERCHANT_DENIED",
    });
  });

  it("blocks over the daily cap", () => {
    expect(
      evaluate("checkout", cart(), rules, { ...ctx, todaySpendMinor: 4_950_000 }),
    ).toMatchObject({ code: "DAILY_CAP" });
  });

  it("blocks a duplicate order", () => {
    const c = cart();
    const fp = cartFingerprint(c.items);
    expect(
      evaluate("checkout", c, rules, { ...ctx, recentOrderFingerprints: [fp] }),
    ).toMatchObject({ code: "DUPLICATE_ORDER" });
  });

  it("blocks a category cap", () => {
    const c: CartLike = {
      items: [
        { offerId: "a", merchant: "MegaMart", category: "electronics", qty: 1, unitPriceMinor: 800000, lineTotalMinor: 800000 },
        { offerId: "b", merchant: "OfficeHub", category: "electronics", qty: 1, unitPriceMinor: 800000, lineTotalMinor: 800000 },
      ],
      totalMinor: 1_600_000,
    };
    expect(evaluate("checkout", c, rules, ctx)).toMatchObject({ code: "CATEGORY_CAP" });
  });

  it("explains every rule, not just the first failure", () => {
    const checks = explain("checkout", cart({}, 2_600_000), rules, ctx);
    expect(checks.some((c) => c.code === "ORDER_CAP" && !c.pass)).toBe(true);
    expect(checks.some((c) => c.code === "DAILY_CAP" && c.pass)).toBe(true);
    expect(checks.every((c) => typeof c.detail === "string")).toBe(true);
  });

  it("applies only cart-level rules for kind=cart", () => {
    expect(evaluate("cart", cart({}, 9_000_000), rules, ctx)).toEqual({ allowed: true });
  });
});
