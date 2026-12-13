import { beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit";
import { makeDb } from "@/lib/db/client";
import { seedCatalog, seedTeamDefaults } from "@/lib/db/seed";
import { carts, policyRules, productOffers } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { buildCart, getCart } from "@/lib/shop/cart";
import {
  PolicyBlocked,
  approveCheckout,
  getOrders,
  rejectCheckout,
  requestCheckout,
} from "@/lib/shop/orders";

const db = makeDb(process.env.DATABASE_URL!, "pg");
const team = (n: number) => `team_checkout_${Date.now()}_${n}`;

beforeAll(async () => {
  await seedCatalog(db);
});

async function pickOffer() {
  const offers = await db.select().from(productOffers);
  const offer = offers.find((o) => o.priceMinor < 500_000 && o.shippingMinor === 0);
  if (!offer) throw new Error("no suitable offer");
  return offer;
}

describe("checkout", () => {
  it("blocks an over-cap checkout and audits it", async () => {
    const teamId = team(1);
    await seedTeamDefaults(db, teamId);
    const offer = await pickOffer();
    await buildCart(teamId, [{ offerId: offer.id, qty: 6 }]);
    await expect(requestCheckout(teamId, "user_1")).rejects.toBeInstanceOf(PolicyBlocked);
    const events = await listAudit(teamId);
    expect(events.some((e) => e.outcome === "blocked")).toBe(true);
    expect(await getOrders(teamId)).toHaveLength(0);
  });

  it("approves into exactly one paid order", async () => {
    const teamId = team(2);
    await seedTeamDefaults(db, teamId);
    const offer = await pickOffer();
    const cart = await buildCart(teamId, [{ offerId: offer.id, qty: 1 }]);
    const pending = await requestCheckout(teamId, "user_2");
    const order = await approveCheckout(pending.id, "user_2", pending.payloadHash);
    expect(order.status).toBe("paid");
    expect(order.totalMinor).toBe(cart.totalMinor);
    const second = await approveCheckout(pending.id, "user_2", pending.payloadHash);
    expect(second.id).toBe(order.id);
    expect(await getOrders(teamId)).toHaveLength(1);
    const events = await listAudit(teamId);
    expect(events.some((e) => e.action === "order.paid")).toBe(true);
  });

  it("rejects a forged hash", async () => {
    const teamId = team(3);
    await seedTeamDefaults(db, teamId);
    const offer = await pickOffer();
    await buildCart(teamId, [{ offerId: offer.id, qty: 1 }]);
    const pending = await requestCheckout(teamId, "user_3");
    await expect(approveCheckout(pending.id, "user_3", "deadbeef")).rejects.toThrow();
    expect(await getOrders(teamId)).toHaveLength(0);
  });

  it("rejects without creating an order", async () => {
    const teamId = team(4);
    await seedTeamDefaults(db, teamId);
    const offer = await pickOffer();
    await buildCart(teamId, [{ offerId: offer.id, qty: 1 }]);
    const pending = await requestCheckout(teamId, "user_4");
    await rejectCheckout(pending.id, "user_4");
    expect(await getOrders(teamId)).toHaveLength(0);
    const events = await listAudit(teamId);
    expect(events.some((e) => e.action === "approval.rejected")).toBe(true);
  });

  it("re-checks policy at approval time", async () => {
    const teamId = team(5);
    await seedTeamDefaults(db, teamId);
    await db
      .update(policyRules)
      .set({ valueJson: 500_000 })
      .where(and(eq(policyRules.teamId, teamId), eq(policyRules.key, "daily_cap_minor")));
    const offer = await pickOffer();
    await buildCart(teamId, [{ offerId: offer.id, qty: 1 }]);
    const first = await requestCheckout(teamId, "user_5");
    const second = await requestCheckout(teamId, "user_5");
    const order = await approveCheckout(first.id, "user_5", first.payloadHash);
    expect(order.status).toBe("paid");
    await expect(approveCheckout(second.id, "user_5", second.payloadHash)).rejects.toBeInstanceOf(PolicyBlocked);
    expect(await getOrders(teamId)).toHaveLength(1);
  });

  it("creates exactly one open cart under concurrency", async () => {
    const teamId = team(6);
    await Promise.all([getCart(teamId), getCart(teamId), getCart(teamId)]);
    const open = await db
      .select()
      .from(carts)
      .where(and(eq(carts.teamId, teamId), eq(carts.status, "open")));
    expect(open).toHaveLength(1);
  });
});
