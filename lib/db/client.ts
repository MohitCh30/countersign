import { Client as NeonClient, neon } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { drizzle as drizzleNeon, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { drizzle as drizzleSocket, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePg, NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getConfig } from "../config";
import * as schema from "./schema";

type InteractiveDb = NodePgDatabase<typeof schema> | NeonDatabase<typeof schema>;
export type Db = NeonHttpDatabase<typeof schema> | InteractiveDb;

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

export async function teamTransaction<T>(
  teamId: string,
  work: (tx: InteractiveDb) => Promise<T>,
): Promise<T> {
  const run = (db: InteractiveDb) =>
    db.transaction(async (tx) => {
      // Take the lock before reading spend so the next statement sees the last commit.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${teamId}, 0))`);
      return work(tx);
    }, { isolationLevel: "read committed" });

  const db = getDb();
  if (db instanceof NodePgDatabase) return run(db);

  // Neon HTTP cannot run an interactive transaction. Workers own sockets per request.
  const client = new NeonClient({ connectionString: getConfig().databaseUrl });
  try {
    await client.connect();
    return await run(drizzleSocket(client, { schema }));
  } finally {
    await client.end();
  }
}

export { schema };
