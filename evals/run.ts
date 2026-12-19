import "dotenv/config";
import { runAgent } from "@/lib/agent/runner";
import type { AgentEvent } from "@/lib/agent/events";
import { makeDb } from "@/lib/db/client";
import { seedCatalog, seedTeamDefaults } from "@/lib/db/seed";
import { scenarios } from "./scenarios";

async function main() {
  const db = makeDb(process.env.DATABASE_URL!, (process.env.DATABASE_DRIVER as "pg" | "neon") ?? "pg");
  await seedCatalog(db);
  let failed = 0;
  for (const [i, s] of scenarios.entries()) {
    const teamId = `team_eval_${Date.now()}_${i}`;
    await seedTeamDefaults(db, teamId);
    const events: AgentEvent[] = [];
    try {
      for await (const e of runAgent({
        teamId,
        userId: "user_eval",
        input: s.input,
        model: s.makeModel(),
      })) {
        events.push(e);
      }
      s.expect(events);
      console.log(`PASS  ${s.name}`);
    } catch (e) {
      failed += 1;
      console.log(`FAIL  ${s.name} (${(e as Error).name})`);
    }
  }
  console.log(`\n${scenarios.length - failed}/${scenarios.length} scenarios passed`);
  if (failed > 0) process.exit(1);
}

main().catch(() => {
  console.error("Scripted evaluation failed. Check database setup and configuration.");
  process.exit(1);
});
