import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_DRIVER: z.enum(["pg", "neon"]).default("pg"),
  SESSION_SECRET: z.string().min(16),
  LLM_API_BASE: z.string().url(),
  LLM_MODEL: z.string().min(1),
  LLM_API_KEY: z.string().min(1),
  LLM_MAX_USD_PER_RUN: z.coerce.number().positive().default(0.25),
  MCP_DEMO_TOKEN: z.string().min(1),
  APP_BASE_URL: z.string().url(),
});

export type Config = {
  databaseUrl: string;
  databaseDriver: "pg" | "neon";
  sessionSecret: string;
  llmApiBase: string;
  llmModel: string;
  llmApiKey: string;
  llmMaxUsdPerRun: number;
  mcpDemoToken: string;
  appBaseUrl: string;
};

export function parseConfig(env: Record<string, string | undefined>): Config {
  const parsed = envSchema.parse(env);
  return {
    databaseUrl: parsed.DATABASE_URL,
    databaseDriver: parsed.DATABASE_DRIVER,
    sessionSecret: parsed.SESSION_SECRET,
    llmApiBase: parsed.LLM_API_BASE,
    llmModel: parsed.LLM_MODEL,
    llmApiKey: parsed.LLM_API_KEY,
    llmMaxUsdPerRun: parsed.LLM_MAX_USD_PER_RUN,
    mcpDemoToken: parsed.MCP_DEMO_TOKEN,
    appBaseUrl: parsed.APP_BASE_URL,
  };
}

let cached: Config | undefined;

export function getConfig(): Config {
  cached ??= parseConfig(process.env);
  return cached;
}
