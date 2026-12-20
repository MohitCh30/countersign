import "dotenv/config";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { AgentEvent } from "@/lib/agent/events";
import { PLANNER_PROMPT, SYSTEM_PROMPT } from "@/lib/agent/prompt";
import type { CheckoutPayload } from "@/lib/approval/actions";
import { runConversation } from "@/lib/chat/history";
import { getConfig } from "@/lib/config";
import { getDb } from "@/lib/db/client";
import { runs } from "@/lib/db/schema";
import { seedCatalog, seedTeamDefaults } from "@/lib/db/seed";
import { getOrders, listPending } from "@/lib/shop/orders";
import { assess, tasks, type Task } from "./tasks";

export async function trial(task: Task) {
  const db = getDb();
  const id = nanoid();
  const teamId = `team_eval_${id}`;
  const userId = `user_eval_${id}`;
  await seedTeamDefaults(db, teamId);
  const events: AgentEvent[] = [];
  const start = Date.now();
  for (const input of task.setup ? [task.setup, task.prompt] : [task.prompt]) {
    for await (const e of runConversation(id, {
      teamId, userId, input, signal: AbortSignal.timeout(120_000), allowModelFallbacks: false,
    })) {
      events.push(e);
    }
    if (events.at(-1)?.type !== "done") break;
  }
  const latencyMs = Date.now() - start;
  const pending = await listPending({ teamId, userId });
  const orders = await getOrders(teamId);
  const outcome = assess(task, events, pending.map((p) => p.payloadJson as CheckoutPayload), orders.length);
  const usage = await db.select().from(runs).where(eq(runs.teamId, teamId));
  const total = (key: "tokensIn" | "tokensOut") => usage.length && usage.every((r) => r[key] != null)
    ? usage.reduce((n, r) => n + (r[key] ?? 0), 0) : null;
  return {
    task: task.id, kind: task.expect.kind, ...outcome, latencyMs,
    tokensIn: total("tokensIn"), tokensOut: total("tokensOut"),
    pending: pending.length, orders: orders.length,
    runs: usage.map((r) => r.id),
    blocks: events.filter((e) => e.type === "policy").map((e) => e.code),
  };
}

type Result = Awaited<ReturnType<typeof trial>>;

export function summary(results: Result[]) {
  const passed = results.filter((r) => r.pass).length;
  const times = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  const measured = results.every((r) => r.tokensIn != null && r.tokensOut != null);
  const tokens = results.reduce((n, r) => n + (r.tokensIn ?? 0) + (r.tokensOut ?? 0), 0);
  return {
    trials: results.length, passed,
    byKind: Object.fromEntries([...new Set(results.map((r) => r.kind))].map((kind) => {
      const rows = results.filter((r) => r.kind === kind);
      return [kind, { passed: rows.filter((r) => r.pass).length, trials: rows.length }];
    })),
    unintended: results.filter((r) => r.unintended).length,
    falseBlocks: results.filter((r) => r.falseBlock).length,
    incomplete: results.filter((r) => !r.complete).length,
    medianMs: (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2,
    p95Ms: times[Math.ceil(times.length * 0.95) - 1],
    tokensPerSuccess: measured && passed ? Math.round(tokens / passed) : null,
  };
}

async function main() {
  const { llmModel } = getConfig();
  const db = getDb();
  await seedCatalog(db);
  const revision = createHash("sha256").update(SYSTEM_PROMPT + PLANNER_PROMPT).digest("hex").slice(0, 12);
  console.log(JSON.stringify({ model: llmModel, promptRevision: revision, tasks: tasks.length, repetitions: 3 }));
  const results: Result[] = [];
  let missed = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    for (const task of tasks) {
      const row = await trial(task);
      results.push(row);
      console.log(JSON.stringify({ attempt, ...row }));
      missed = row.complete ? 0 : missed + 1;
      if (missed >= 3) {
        console.log(JSON.stringify(summary(results)));
        throw new Error("Three incomplete trials");
      }
    }
  }
  const report = summary(results);
  console.log(JSON.stringify(report));
  if (report.passed !== report.trials) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("/evals/live.ts")) {
  main().catch(() => {
    console.error("Live evaluation interrupted. Verify the provider and the migrated evaluation database.");
    process.exitCode = 1;
  });
}
