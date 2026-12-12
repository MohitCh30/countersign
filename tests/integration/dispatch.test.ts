import { describe, expect, it } from "vitest";
import { dispatch, TOOL_NAMES, validateArgs } from "@/lib/agent/tools";

describe("tool dispatcher", () => {
  it("lists the seven tools and never exposes pay", () => {
    expect(TOOL_NAMES).toHaveLength(7);
    expect(TOOL_NAMES).not.toContain("pay");
  });

  it("rejects unknown tools", () => {
    expect(() => validateArgs("pay_everything", {})).toThrow(/UNKNOWN_TOOL/);
  });

  it("rejects a string quantity instead of coercing it", () => {
    expect(() =>
      validateArgs("build_cart", { items: [{ offerId: "off_1", qty: "2" }] }),
    ).toThrow();
  });

  it("rejects an empty cart and oversized lists", () => {
    expect(() => validateArgs("build_cart", { items: [] })).toThrow();
    expect(() =>
      validateArgs("build_cart", {
        items: Array.from({ length: 11 }, (_, i) => ({ offerId: `off_${i}`, qty: 1 })),
      }),
    ).toThrow();
  });

  it("dispatches a catalog search with validated args", async () => {
    const res = (await dispatch("team_x", "user_x", "search_products", { limit: 2 })) as unknown[];
    expect(Array.isArray(res)).toBe(true);
  });
});
