import { describe, expect, it } from "vitest";
import { formatINR, toMinor } from "@/lib/money";

describe("money", () => {
  it("parses rupees into minor units", () => {
    expect(toMinor("₹1,234.50")).toBe(123450);
    expect(toMinor("500")).toBe(50000);
    expect(toMinor(1234.5)).toBe(123450);
    expect(toMinor("0.01")).toBe(1);
  });

  it("rejects bad money", () => {
    expect(() => toMinor(-1)).toThrow();
    expect(() => toMinor(10.005)).toThrow();
    expect(() => toMinor("abc")).toThrow();
    expect(() => toMinor("")).toThrow();
    expect(() => toMinor(Number.NaN)).toThrow();
    expect(() => toMinor(2_000_000_000)).toThrow();
  });

  it("formats minor units as INR", () => {
    expect(formatINR(2500)).toBe("₹25.00");
    expect(formatINR(123450)).toBe("₹1,234.50");
  });
});
