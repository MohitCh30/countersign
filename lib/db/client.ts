import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getConfig } from "../config";
import * as schema from "./schema";

export type Db = NeonHttpDatabase<typeof schema> | NodePgDatabase<typeof schema>;

export function resolveDriver(
  url: string,
  explicit: "pg" | "neon" | undefined,
  onWorkers: boolean,
): "pg" | "neon" {
  if (onWorkers) return "neon";
  if (explicit) return explicit;
  return /neon\.tech/.test(url) ? "neon" : "pg";
}

function isWorkersRuntime(): boolean {
  const ua = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? "";
  return /Cloudflare-Workers/i.test(ua);
}

export function makeDb(url: string, driver: "pg" | "neon"): Db {
  if (driver === "neon") return drizzleNeon(neon(url), { schema });
  return drizzlePg(new Pool({ connectionString: url }), { schema });
}

let cached: Db | undefined;

export function getDb(): Db {
  if (!cached) {
    const c = getConfig();
    cached = makeDb(c.databaseUrl, resolveDriver(c.databaseUrl, c.databaseDriver, isWorkersRuntime()));
  }
  return cached;
}

export { schema };
