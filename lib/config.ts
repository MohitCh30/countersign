import { z } from "zod";

export type LlmEndpoint = { model: string; baseUrl: string; apiKey: string };

const fallbackSchema = z.array(z.strictObject({
  model: z.string().trim().min(1),
  baseUrl: z.string().url().optional(),
  apiKeyEnv: z.string().regex(/^[A-Z][A-Z0-9_]*_API_KEY$/).optional(),
})).max(4);

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  DATABASE_DRIVER: z.enum(["pg", "neon"]).default("pg"),
  SESSION_SECRET: z.string().min(16),
  LLM_API_BASE: z.string().url(),
  LLM_MODEL: z.string().min(1),
  LLM_API_KEY: z.string().min(1),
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
  llmFallbacks: LlmEndpoint[];
  mcpDemoToken: string;
  appBaseUrl: string;
};

function parseFallbacks(env: Record<string, string | undefined>, primary: LlmEndpoint): LlmEndpoint[] {
  const raw = env.LLM_FALLBACKS?.trim();
  if (!raw) return [];
  let entries: z.infer<typeof fallbackSchema>;
  try {
    entries = fallbackSchema.parse(JSON.parse(raw));
  } catch {
    throw new Error("LLM_FALLBACKS must be a JSON array of up to four model entries.");
  }
  const seen = new Set<string>();
  const endpointId = ({ baseUrl, model }: LlmEndpoint) =>
    JSON.stringify([new URL(baseUrl).href.replace(/\/+$/, ""), model]);
  seen.add(endpointId(primary));
  return entries.map(({ model, baseUrl, apiKeyEnv }, index) => {
    const entry = `LLM_FALLBACKS entry ${index + 1}`;
    if (baseUrl) {
      const url = new URL(baseUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
        throw new Error(`${entry} requires an HTTPS API base URL without credentials, query or fragment.`);
      }
      if (!apiKeyEnv || apiKeyEnv === "LLM_API_KEY") {
        throw new Error(`${entry} requires a separate provider API key variable.`);
      }
    } else if (apiKeyEnv) {
      throw new Error(`${entry} requires baseUrl when apiKeyEnv is set.`);
    }
    const apiKey = apiKeyEnv ? env[apiKeyEnv]?.trim() : primary.apiKey;
    if (!apiKey) throw new Error(`${entry} is missing its provider API key.`);
    const endpoint = { model, baseUrl: baseUrl ?? primary.baseUrl, apiKey };
    const id = endpointId(endpoint);
    if (seen.has(id)) throw new Error(`${entry} duplicates an earlier model endpoint.`);
    seen.add(id);
    return endpoint;
  });
}

export function parseConfig(env: Record<string, string | undefined>): Config {
  const parsed = envSchema.parse(env);
  return {
    databaseUrl: parsed.DATABASE_URL,
    databaseDriver: parsed.DATABASE_DRIVER,
    sessionSecret: parsed.SESSION_SECRET,
    llmApiBase: parsed.LLM_API_BASE,
    llmModel: parsed.LLM_MODEL,
    llmApiKey: parsed.LLM_API_KEY,
    llmFallbacks: parseFallbacks(env, {
      model: parsed.LLM_MODEL,
      baseUrl: parsed.LLM_API_BASE,
      apiKey: parsed.LLM_API_KEY,
    }),
    mcpDemoToken: parsed.MCP_DEMO_TOKEN,
    appBaseUrl: parsed.APP_BASE_URL,
  };
}

let cached: Config | undefined;

export function getConfig(): Config {
  cached ??= parseConfig(process.env);
  return cached;
}
