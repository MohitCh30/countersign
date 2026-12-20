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
    expect(c.llmFallbacks).toEqual([]);
  });

  it("throws on a missing SESSION_SECRET", () => {
    expect(() => parseConfig({ ...valid, SESSION_SECRET: undefined })).toThrow();
  });

  it("preserves route order and uses only the intended provider credentials", () => {
    const llm = parseConfig({
      ...valid,
      LLM_FALLBACKS: JSON.stringify([
        { model: "same-provider" },
        { model: "other-provider", baseUrl: "https://other.example/v1", apiKeyEnv: "OTHER_API_KEY" },
      ]),
      OTHER_API_KEY: "synthetic-key",
    });
    expect(llm.llmFallbacks).toEqual([
      { model: "same-provider", baseUrl: valid.LLM_API_BASE, apiKey: valid.LLM_API_KEY },
      { model: "other-provider", baseUrl: "https://other.example/v1", apiKey: "synthetic-key" },
    ]);
  });

  it.each([
    [{ model: valid.LLM_MODEL }],
    [{ model: "different", baseUrl: "https://other.example/v1" }],
    [{ model: "different", baseUrl: "https://other.example/v1", apiKeyEnv: "LLM_API_KEY" }],
    [{ model: "different", baseUrl: "https://other.example/v1", apiKeyEnv: "MISSING_API_KEY" }],
    [{ model: "different", baseUrl: "http://other.example/v1", apiKeyEnv: "OTHER_API_KEY" }],
  ])("rejects unusable or unsafe fallback entries", (entry) => {
    expect(() => parseConfig({
      ...valid, LLM_FALLBACKS: JSON.stringify([entry]), OTHER_API_KEY: "synthetic-key",
    })).toThrow(/LLM_FALLBACKS/);
  });

  it("does not include malformed configuration values in errors", () => {
    expect(() => parseConfig({ ...valid, LLM_FALLBACKS: "sensitive" }))
      .toThrow(/^LLM_FALLBACKS must be a JSON array of up to four model entries\.$/);
  });
});
