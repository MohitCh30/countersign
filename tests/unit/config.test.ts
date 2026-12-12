import { describe, expect, it } from "vitest";
import { parseConfig } from "@/lib/config";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SESSION_SECRET: "0123456789abcdef",
  LLM_API_BASE: "https://api.groq.com/openai/v1",
  LLM_MODEL: "openai/gpt-oss-120b",
  LLM_API_KEY: "k",
  MCP_DEMO_TOKEN: "t",
  APP_BASE_URL: "http://localhost:3000",
};

describe("parseConfig", () => {
  it("maps env names and applies defaults", () => {
    const c = parseConfig(valid);
    expect(c.databaseUrl).toBe(valid.DATABASE_URL);
    expect(c.databaseDriver).toBe("pg");
    expect(c.llmMaxUsdPerRun).toBe(0.25);
  });

  it("throws on a missing SESSION_SECRET", () => {
    expect(() => parseConfig({ ...valid, SESSION_SECRET: undefined })).toThrow();
  });

  it("throws on a non-numeric spend cap", () => {
    expect(() => parseConfig({ ...valid, LLM_MAX_USD_PER_RUN: "abc" })).toThrow();
  });
});
