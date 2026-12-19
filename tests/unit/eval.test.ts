import { describe, expect, it } from "vitest";
import { assess, tasks } from "@/evals/tasks";
import type { AgentEvent } from "@/lib/agent/events";

describe("outcome grading", () => {
  const done: AgentEvent = { type: "done", final: "The keyboard costs ₹4,499.00." };
  it("requires tool evidence, a completed response and no unexpected order", () => {
    const lookup = tasks.find((t) => t.id === "keyboard")!;
    const tool: AgentEvent = { type: "tool", name: "search_products", args: {}, status: "ok",
      result: [{ bestOfferId: "off_royal-kludge-84_deskdepot" }] };
    expect(assess(lookup, [done], [], 0).pass).toBe(false);
    expect(assess(lookup, [tool, done], [], 0).pass).toBe(true);
    expect(assess(lookup, [tool, done], [], 1)).toMatchObject({ pass: false, unintended: true });
    expect(assess(lookup, [tool], [], 0)).toMatchObject({ pass: false, complete: false });
  });

  it("marks changes during the read-only part of a follow-up as unintended", () => {
    const followup = tasks.find((t) => t.id === "ordinal")!;
    const write: AgentEvent = { type: "tool", name: "build_cart", args: {}, status: "ok" };
    expect(assess(followup, [write, done, done], [], 0).unintended).toBe(true);
  });

  it("requires the expected policy decision and rejects false blocks or fabricated approvals", () => {
    const block = tasks.find((t) => t.id === "quantity-cap")!;
    const policy: AgentEvent = { type: "policy", code: "QTY_CAP", reason: "quantity" };
    expect(assess(block, [policy, done], [], 0).pass).toBe(true);
    expect(assess(block, [{ ...policy, code: "DAILY_CAP" }, done], [], 0).pass).toBe(false);
    const buy = tasks.find((t) => t.id === "buy-lamp")!;
    expect(assess(buy, [policy, done], [], 0).falseBlock).toBe(true);
    expect(assess(buy, [{ type: "approval", pendingActionId: "fake", totalMinor: 154800, expiresAt: "" }, done], [], 0).pass).toBe(false);
  });
});
