import "dotenv/config";
import { migrate as migrateNeon } from "drizzle-orm/neon-http/migrator";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { NeonHttpDatabase } from "drizzle-orm/neon-http";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { getConfig } from "../config";
import { makeDb } from "./client";
import type * as schema from "./schema";

export async function runMigrations(db: ReturnType<typeof makeDb>, driver: "pg" | "neon") {
  if (driver === "neon") {
    await migrateNeon(db as NeonHttpDatabase<typeof schema>, { migrationsFolder: "drizzle" });
  } else {
    await migratePg(db as NodePgDatabase<typeof schema>, { migrationsFolder: "drizzle" });
  }
}

async function main() {
  const c = getConfig();
  await runMigrations(makeDb(c.databaseUrl, c.databaseDriver), c.databaseDriver);
  console.log("migrations applied");
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
