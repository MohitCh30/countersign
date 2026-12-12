import { describe, expect, it } from "vitest";
import { parsePlannerOutput, plannerSchema } from "@/lib/agent/prompt";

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
