import { and, eq, ilike, inArray, or } from "drizzle-orm";
import { getDb } from "../db/client";
import { productOffers, products, reviews } from "../db/schema";

export type ProductSummary = {
  id: string;
  name: string;
  category: string;
  minPriceMinor: number;
  bestOfferId: string;
  merchantCount: number;
};

export type Offer = {
  id: string;
  productId: string;
  merchant: string;
  priceMinor: number;
  shippingMinor: number;
  inStock: boolean;
};

export type Review = { id: string; author: string; rating: number; body: string };

export async function searchProducts(
  q: { query?: string; category?: string; maxPriceMinor?: number; limit?: number } = {},
): Promise<ProductSummary[]> {
  const db = getDb();
  const limit = Math.min(Math.max(q.limit ?? 5, 1), 10);
  const terms = (q.query ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const textFilter =
    terms.length > 0
      ? or(
          ...terms.flatMap((t) => [
            ilike(products.name, `%${t}%`),
            ilike(products.description, `%${t}%`),
          ]),
        )
      : undefined;
  const rows = await db
    .select()
    .from(products)
    .where(and(q.category ? eq(products.category, q.category) : undefined, textFilter));
  if (rows.length === 0) return [];
  const offers = await db
    .select()
    .from(productOffers)
    .where(inArray(productOffers.productId, rows.map((r) => r.id)));
  const out: ProductSummary[] = [];
  for (const p of rows) {
    const inStock = offers.filter((o) => o.productId === p.id && o.inStock);
    if (inStock.length === 0) continue;
    const [best] = inStock.sort(compareDelivered);
    const minPriceMinor = best.priceMinor + best.shippingMinor;
    if (q.maxPriceMinor !== undefined && minPriceMinor > q.maxPriceMinor) continue;
    out.push({
      id: p.id,
      name: p.name,
      category: p.category,
      minPriceMinor,
      bestOfferId: best.id,
      merchantCount: inStock.length,
    });
  }
  return out.sort((a, b) => a.minPriceMinor - b.minPriceMinor || a.id.localeCompare(b.id)).slice(0, limit);
}

function compareDelivered(a: Offer, b: Offer) {
  return Number(b.inStock) - Number(a.inStock)
    || (a.priceMinor + a.shippingMinor) - (b.priceMinor + b.shippingMinor)
    || a.id.localeCompare(b.id);
}

export async function getOffers(productId: string): Promise<Offer[]> {
  const db = getDb();
  const offers = await db.select().from(productOffers).where(eq(productOffers.productId, productId));
  return offers.sort(compareDelivered);
}

export async function getReviews(productId: string, limit = 3): Promise<Review[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(reviews)
    .where(eq(reviews.productId, productId))
    .limit(Math.min(Math.max(limit, 1), 5));
  return rows.map((r) => ({ id: r.id, author: r.author, rating: r.rating, body: r.body }));
}
