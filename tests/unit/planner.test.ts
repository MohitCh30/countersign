import { describe, expect, it } from "vitest";
import { deliveredBudget, parsePlannerOutput, plannerSchema } from "@/lib/agent/prompt";

const valid = { goal: "find a keyboard", constraints: ["under 5000"], nextAction: "search", rationale: "search first" };

describe("planner schema", () => {
  it("parses valid JSON, including fenced JSON", () => {
    expect(parsePlannerOutput(JSON.stringify(valid))).toEqual(valid);
    expect(parsePlannerOutput("```json\n" + JSON.stringify(valid) + "\n```")).toEqual(valid);
  });

  it("strips extra keys", () => {
    const out = plannerSchema.parse({ ...valid, extra: "x" });
    expect(out).not.toHaveProperty("extra");
  });

  it("rejects an invalid nextAction and an over-long rationale", () => {
    expect(() => plannerSchema.parse({ ...valid, nextAction: "pay_now" })).toThrow();
    expect(() => plannerSchema.parse({ ...valid, rationale: "x".repeat(10_000) })).toThrow();
  });

  it("rejects non-JSON", () => {
    expect(() => parsePlannerOutput("hello")).toThrow();
  });
});

describe("delivered budgets", () => {
  it.each([
    ["under ₹1,600 and check out", 160_000],
    ["below 1500.", 150_000],
    ["up to Rs. 1,09,999.95 delivered", 10_999_995],
    ["no more than 1,500 including shipping", 150_000],
    ["at most 5000 rupees", 500_000],
  ] as const)("uses the exact monetary amount in %s", (input, amount) => {
    expect(deliveredBudget(input, null)).toBe(amount);
  });

  it("never uses a partial currency amount or treats product dimensions as a price", () => {
    expect(deliveredBudget("under ₹1,60 delivered", null)).toBeUndefined();
    expect(deliveredBudget("under ₹1500.999", null)).toBeUndefined();
    expect(deliveredBudget("under 27 inches", null)).toBeUndefined();
    expect(deliveredBudget("under ₹1,500", { ...plannerSchema.parse(valid), maxTotalRupees: 9999 })).toBe(150_000);
  });
});
