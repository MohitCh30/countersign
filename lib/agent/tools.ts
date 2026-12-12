import { z } from "zod";
import { getDb } from "../db/client";
import { policyRules } from "../db/schema";
import { eq } from "drizzle-orm";
import { applyCoupon, buildCart, getCart } from "../shop/cart";
import { getOffers, getReviews, searchProducts } from "../shop/catalog";
import { requestCheckout } from "../shop/orders";
import { toMinor } from "../money";

export const argsSchemas = {
  search_products: z.object({
    query: z.string().max(80).optional(),
    category: z.string().max(40).optional(),
    maxPriceRupees: z.number().positive().max(1_000_000).optional(),
    limit: z.number().int().min(1).max(10).optional(),
  }),
  get_offers: z.object({ productId: z.string().min(1).max(64) }),
  get_reviews: z.object({
    productId: z.string().min(1).max(64),
    limit: z.number().int().min(1).max(5).optional(),
  }),
  build_cart: z.object({
    items: z
      .array(z.object({ offerId: z.string().min(1).max(64), qty: z.number().int().min(1).max(999) }))
      .min(1)
      .max(10),
  }),
  apply_coupon: z.object({ code: z.string().min(1).max(20) }),
  get_cart: z.object({}),
  request_checkout: z.object({}),
};

export type ToolName = keyof typeof argsSchemas;
export const TOOL_NAMES = Object.keys(argsSchemas) as ToolName[];

export function validateArgs(name: string, args: unknown): unknown {
  if (!(name in argsSchemas)) throw new Error(`UNKNOWN_TOOL: ${name}`);
  return argsSchemas[name as ToolName].parse(args);
}

export async function dispatch(
  teamId: string,
  userId: string,
  name: string,
  args: unknown,
): Promise<unknown> {
  const parsed = validateArgs(name, args);
  switch (name as ToolName) {
    case "search_products": {
      const p = parsed as { maxPriceRupees?: number };
      const { maxPriceRupees, ...rest } = p;
      return searchProducts({
        ...rest,
        maxPriceMinor: maxPriceRupees === undefined ? undefined : toMinor(maxPriceRupees),
      });
    }
    case "get_offers":
      return getOffers((parsed as { productId: string }).productId);
    case "get_reviews": {
      const p = parsed as { productId: string; limit?: number };
      return getReviews(p.productId, p.limit);
    }
    case "build_cart":
      return buildCart(teamId, (parsed as { items: { offerId: string; qty: number }[] }).items);
    case "apply_coupon":
      return applyCoupon(teamId, (parsed as { code: string }).code);
    case "get_cart":
      return getCart(teamId);
    case "request_checkout": {
      const pending = await requestCheckout(teamId, userId);
      return {
        pendingActionId: pending.id,
        totalMinor: (pending.payloadJson as { totalMinor: number }).totalMinor,
        expiresAt: pending.expiresAt,
        message: "Checkout is waiting for human approval. Do not claim the payment happened.",
      };
    }
  }
}

export async function teamPolicy(teamId: string) {
  const rows = await getDb().select().from(policyRules).where(eq(policyRules.teamId, teamId));
  return rows.map((r) => ({ key: r.key, value: r.valueJson }));
}
