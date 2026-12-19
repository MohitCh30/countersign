import { beforeAll, describe, expect, it } from "vitest";
import { makeDb } from "@/lib/db/client";
import { seedCatalog } from "@/lib/db/seed";
import { getOffers, getReviews, searchProducts } from "@/lib/shop/catalog";

beforeAll(async () => {
  await seedCatalog(makeDb(process.env.DATABASE_URL!, "pg"));
});

describe("catalog", () => {
  it("filters by query and category", async () => {
    const rows = await searchProducts({ query: "keyboard", limit: 10 });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.name.toLowerCase().includes("keyboard") || r.category === "electronics")).toBe(true);
    const furniture = await searchProducts({ category: "furniture" });
    expect(furniture.every((r) => r.category === "furniture")).toBe(true);
  });

  it("filters by max price using the lowest offer", async () => {
    const rows = await searchProducts({ query: "keyboard", maxPriceMinor: 500000, limit: 10 });
    expect(rows.every((r) => r.minPriceMinor <= 500000)).toBe(true);
  });

  it("filters and sorts by delivered prices, with stable IDs for follow-ups", async () => {
    const below = await searchProducts({ query: "lamp", maxPriceMinor: 150_000 });
    expect(below).toEqual([]);
    const at = await searchProducts({ query: "lamp", maxPriceMinor: 154_800 });
    expect(at[0]).toMatchObject({ minPriceMinor: 154_800, bestOfferId: "off_desk-lamp_megamart" });
    const all = await searchProducts();
    expect(all.map((p) => p.minPriceMinor)).toEqual(all.map((p) => p.minPriceMinor).sort((a, b) => a - b));
  });

  it("caps the limit at 10", async () => {
    const rows = await searchProducts({ limit: 100 });
    expect(rows.length).toBeLessThanOrEqual(10);
  });

  it("returns offers and reviews for a known product", async () => {
    const [first] = await searchProducts({ limit: 1 });
    const offers = await getOffers(first.id);
    expect(offers.length).toBeGreaterThan(0);
    const revs = await getReviews(first.id, 100);
    expect(revs.length).toBeLessThanOrEqual(5);
  });

  it("returns empty for an unknown product", async () => {
    expect(await getOffers("prod_nope")).toEqual([]);
    expect(await getReviews("prod_nope")).toEqual([]);
  });
});
