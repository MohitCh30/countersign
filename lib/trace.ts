import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, type Db } from "./db/client";
import { runs, traces } from "./db/schema";

export type SpanType = "llm" | "tool" | "code" | "policy" | "approval";

export type SpanInput = {
  runId: string;
  parentId?: number;
  type: SpanType;
  name: string;
  inputSummary?: string;
  outputSummary?: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs?: number;
  status?: "ok" | "error" | "blocked";
  error?: string;
};

export async function startRun(teamId: string, goal: string): Promise<string> {
  const id = `run_${nanoid(10)}`;
  await getDb()
    .update(runs)
    .set({ status: "cancelled", cancelReason: "stale" })
    .where(and(eq(runs.teamId, teamId), eq(runs.status, "running")));
  await getDb().insert(runs).values({ id, teamId, goal: goal.slice(0, 300) });
  return id;
}

export async function recordSpans(spans: SpanInput[], db: Db = getDb()): Promise<void> {
  if (spans.length === 0) return;
  await db.insert(traces).values(spans.map(toRow));
}

function toRow(span: SpanInput) {
  return {
    runId: span.runId,
    parentId: span.parentId,
    type: span.type,
    name: span.name,
    inputSummary: span.inputSummary?.slice(0, 500),
    outputSummary: span.outputSummary?.slice(0, 500),
    tokensIn: span.tokensIn ?? null,
    tokensOut: span.tokensOut ?? null,
    latencyMs: span.latencyMs ?? 0,
    status: span.status ?? "ok",
    error: span.error?.slice(0, 500),
  };
}

export async function finishRun(
  runId: string,
  patch: {
    status: "done" | "cancelled" | "error";
    turns?: number;
    tokensIn?: number;
    tokensOut?: number;
    latencyMs?: number;
    cancelReason?: string;
  },
): Promise<void> {
  await getDb()
    .update(runs)
    .set({
      status: patch.status,
      turns: patch.turns ?? 0,
      tokensIn: patch.tokensIn ?? null,
      tokensOut: patch.tokensOut ?? null,
      latencyMs: patch.latencyMs ?? 0,
      cancelReason: patch.cancelReason?.slice(0, 300),
    })
    .where(eq(runs.id, runId));
}
