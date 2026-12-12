import { beforeAll, describe, expect, it } from "vitest";
import { makeDb } from "@/lib/db/client";
import { seedCatalog } from "@/lib/db/seed";
import { productOffers } from "@/lib/db/schema";
import { applyCoupon, buildCart, getCart } from "@/lib/shop/cart";

const db = makeDb(process.env.DATABASE_URL!, "pg");
const team = `team_cart_${Date.now()}`;

beforeAll(async () => {
  await seedCatalog(db);
});

describe("cart", () => {
  it("prices lines from the database, never from the caller", async () => {
    const [offer] = await db.select().from(productOffers).limit(1);
    const view = await buildCart(team, [{ offerId: offer.id, qty: 2 }]);
    expect(view.items[0].unitPriceMinor).toBe(offer.priceMinor);
    expect(view.items[0].lineTotalMinor).toBe(offer.priceMinor * 2);
    expect(Number.isInteger(view.totalMinor)).toBe(true);
  });

  it("rejects bad quantities", async () => {
    const [offer] = await db.select().from(productOffers).limit(1);
    await expect(buildCart(team, [{ offerId: offer.id, qty: 0 }])).rejects.toThrow();
    await expect(buildCart(team, [{ offerId: offer.id, qty: -1 }])).rejects.toThrow();
    await expect(buildCart(team, [{ offerId: offer.id, qty: 1.5 }])).rejects.toThrow();
    await expect(buildCart(team, [{ offerId: offer.id, qty: 1000 }])).rejects.toThrow();
  });

  it("rejects an unknown offer", async () => {
    await expect(buildCart(team, [{ offerId: "off_nope", qty: 1 }])).rejects.toThrow();
  });

  it("applies only known coupons and caps the discount", async () => {
    const [offer] = await db.select().from(productOffers).limit(1);
    await buildCart(team, [{ offerId: offer.id, qty: 1 }]);
    await expect(applyCoupon(team, "BAD")).rejects.toThrow();
    const view = await applyCoupon(team, "SAVE10");
    expect(view.discountMinor).toBe(Math.min(Math.round(view.subtotalMinor / 10), 50_000));
    expect((await getCart(team)).couponCode).toBe("SAVE10");
  });
});
