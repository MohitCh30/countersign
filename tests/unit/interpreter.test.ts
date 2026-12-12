import { describe, expect, it } from "vitest";
import { ProgramLimit, runProgram, UnsupportedSyntax, type ShopApi } from "@/lib/code/interpreter";

const caps = { maxCalls: 10, maxStatements: 50, timeoutMs: 500 };

const shop: ShopApi = {
  searchProducts: async (args) => [{ id: "p1", args }],
  getOffers: async () => [{ id: "o1", priceMinor: 100 }],
  slow: () => new Promise(() => {}),
};

async function run(src: string, c = caps) {
  return runProgram(src, shop, c);
}

describe("code-mode interpreter", () => {
  it("runs allowed shop calls with locals and control flow", async () => {
    const res = await run(`
      const rows = await shop.searchProducts({ query: "kb" });
      const offers = await shop.getOffers(rows[0].id);
      let total = 0;
      for (let i = 0; i < offers.length; i++) {
        total = total + offers[i].priceMinor;
      }
      total
    `);
    expect(res.calls).toBe(2);
    expect(res.result).toBe(100);
  });

  it("rejects require, process and imports", async () => {
    await expect(run(`require("fs")`)).rejects.toBeInstanceOf(UnsupportedSyntax);
    await expect(run(`process.exit(1)`)).rejects.toBeInstanceOf(UnsupportedSyntax);
    await expect(run(`import x from "fs"`)).rejects.toBeInstanceOf(UnsupportedSyntax);
  });

  it("rejects non-shop member access and prototype tricks", async () => {
    await expect(run(`shop.constructor`)).rejects.toBeInstanceOf(UnsupportedSyntax);
    await expect(run(`const x = {}; x.__proto__`)).rejects.toBeInstanceOf(UnsupportedSyntax);
    await expect(run(`const f = shop.searchProducts; f({})`)).rejects.toBeInstanceOf(UnsupportedSyntax);
  });

  it("enforces the call budget", async () => {
    await expect(run(`await shop.getOffers("a"); await shop.getOffers("b")`, { ...caps, maxCalls: 1 })).rejects.toBeInstanceOf(ProgramLimit);
  });

  it("enforces the statement budget on a big loop", async () => {
    await expect(run(`for (let i = 0; i < 100000; i++) { i }`)).rejects.toBeInstanceOf(ProgramLimit);
  });

  it("times out a hanging call", async () => {
    await expect(run(`await shop.slow()`, { ...caps, timeoutMs: 50 })).rejects.toBeInstanceOf(ProgramLimit);
  });
});
