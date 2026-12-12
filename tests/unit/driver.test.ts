import { describe, expect, it } from "vitest";
import { resolveDriver } from "@/lib/db/client";

describe("resolveDriver", () => {
  it("always uses neon-http on Workers", () => {
    expect(resolveDriver("postgres://localhost/db", "pg", true)).toBe("neon");
  });
  it("honours an explicit driver off Workers", () => {
    expect(resolveDriver("postgres://localhost/db", "neon", false)).toBe("neon");
  });
  it("infers from the URL when nothing is given", () => {
    expect(resolveDriver("postgres://u:p@ep-x.neon.tech/db", undefined, false)).toBe("neon");
    expect(resolveDriver("postgres://localhost/db", undefined, false)).toBe("pg");
  });
});
