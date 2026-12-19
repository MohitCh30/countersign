import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { teamTransaction, type Db } from "../db/client";
import { combineOffers } from "../policy/engine";
import { cartItems, carts, productOffers, products } from "../db/schema";

export type CartLine = {
  offerId: string;
  name: string;
  merchant: string;
  category: string;
  qty: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
};

export type CartView = {
  cartId: string;
  items: CartLine[];
  subtotalMinor: number;
  shippingMinor: number;
  discountMinor: number;
  totalMinor: number;
  couponCode: string | null;
};

const COUPONS: Record<string, (subtotalMinor: number) => number> = {
  SAVE10: (subtotal) => Math.min(Math.round(subtotal / 10), 50_000),
};

async function openCart(db: Db, teamId: string) {
  const [existing] = await db
    .select()
    .from(carts)
    .where(and(eq(carts.teamId, teamId), eq(carts.status, "open")))
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(carts)
    .values({ id: `cart_${nanoid(10)}`, teamId })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [row] = await db
    .select()
    .from(carts)
    .where(and(eq(carts.teamId, teamId), eq(carts.status, "open")))
    .limit(1);
  return row;
}

export async function buildCart(
  teamId: string,
  items: { offerId: string; qty: number }[],
): Promise<CartView> {
  if (items.length === 0) throw new Error("cart is empty");
  for (const it of items) {
    if (!Number.isInteger(it.qty) || it.qty <= 0) throw new Error("qty must be a positive integer");
  }
  const lines = combineOffers(items);
  if (lines.some((line) => line.qty > 999)) throw new Error("qty too large");
  return teamTransaction(teamId, async (db) => {
    const offers = await db
      .select()
      .from(productOffers)
      .where(inArray(productOffers.id, lines.map((i) => i.offerId)));
    const byId = new Map(offers.map((o) => [o.id, o]));
    for (const it of lines) {
      const o = byId.get(it.offerId);
      if (!o) throw new Error(`unknown offer ${it.offerId}`);
      if (!o.inStock) throw new Error(`offer ${it.offerId} is out of stock`);
    }
    const cart = await openCart(db, teamId);
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await db.insert(cartItems).values(
      lines.map((it) => ({
        id: `ci_${nanoid(10)}`,
        cartId: cart.id,
        offerId: it.offerId,
        qty: it.qty,
        unitPriceMinor: byId.get(it.offerId)!.priceMinor,
      })),
    );
    await db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cart.id));
    return readCart(db, teamId);
  });
}

export function getCart(teamId: string): Promise<CartView> {
  return teamTransaction(teamId, (db) => readCart(db, teamId));
}

export async function readCart(db: Db, teamId: string): Promise<CartView> {
  const cart = await openCart(db, teamId);
  const rows = combineOffers(await db
    .select({
      offerId: cartItems.offerId,
      qty: cartItems.qty,
      unitPriceMinor: cartItems.unitPriceMinor,
      shippingMinor: productOffers.shippingMinor,
      merchant: productOffers.merchant,
      name: products.name,
      category: products.category,
    })
    .from(cartItems)
    .innerJoin(productOffers, eq(cartItems.offerId, productOffers.id))
    .innerJoin(products, eq(productOffers.productId, products.id))
    .where(eq(cartItems.cartId, cart.id)));

  const items: CartLine[] = rows.map((r) => ({
    offerId: r.offerId,
    name: r.name,
    merchant: r.merchant,
    category: r.category,
    qty: r.qty,
    unitPriceMinor: r.unitPriceMinor,
    lineTotalMinor: r.qty * r.unitPriceMinor,
  }));
  const subtotalMinor = items.reduce((s, i) => s + i.lineTotalMinor, 0);
  const shippingMinor = rows.reduce((s, r) => s + r.shippingMinor, 0);
  const discountMinor = cart.couponCode ? (COUPONS[cart.couponCode]?.(subtotalMinor) ?? 0) : 0;
  return {
    cartId: cart.id,
    items,
    subtotalMinor,
    shippingMinor,
    discountMinor,
    totalMinor: subtotalMinor + shippingMinor - discountMinor,
    couponCode: cart.couponCode,
  };
}

export async function applyCoupon(teamId: string, code: string): Promise<CartView> {
  if (!Object.hasOwn(COUPONS, code)) throw new Error("unknown coupon");
  return teamTransaction(teamId, async (db) => {
    const cart = await openCart(db, teamId);
    await db
      .update(carts)
      .set({ couponCode: code, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
    return readCart(db, teamId);
  });
}
