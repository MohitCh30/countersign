import { describe, expect, it } from "vitest";
import { makeDb } from "@/lib/db/client";
import { seedCatalog, seedTeamDefaults } from "@/lib/db/seed";
import { policyRules, productOffers, products } from "@/lib/db/schema";

const db = makeDb(process.env.DATABASE_URL!, "pg");

describe("seed", () => {
  it("inserts the catalog with integer prices", async () => {
    const n = await seedCatalog(db);
    const rows = await db.select().from(products);
    expect(rows.length).toBeGreaterThanOrEqual(n);
    const offers = await db.select().from(productOffers);
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers) {
      expect(Number.isInteger(o.priceMinor)).toBe(true);
      expect(o.priceMinor).toBeGreaterThan(0);
    }
  });

  it("seeds team policy defaults once", async () => {
    await seedTeamDefaults(db, "team_test_seed");
    await seedTeamDefaults(db, "team_test_seed");
    const rules = await db.select().from(policyRules);
    const mine = rules.filter((r) => r.teamId === "team_test_seed");
    expect(mine).toHaveLength(8);
  });
});
