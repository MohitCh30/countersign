import { Agent, Runner, assistant, user, tool } from "@openai/agents";
import { z } from "zod";
import { eq } from "drizzle-orm";
import type { ChatMessage } from "../chat/history";
import { getConfig } from "../config";
import { getDb } from "../db/client";
import { runs } from "../db/schema";
import { runProgram, type ShopApi } from "../code/interpreter";
import { finishRun, recordSpans, startRun, type SpanInput } from "../trace";
import { PolicyBlocked } from "../shop/orders";
import { argsSchemas, dispatch, toolDescriptions, TOOL_NAMES, type ToolName } from "./tools";
import { deliveredBudget, PLANNER_PROMPT, parsePlannerOutput, SYSTEM_PROMPT, type PlannerOutput } from "./prompt";
import { LIMITS } from "./limits";
import { ModelUnavailable, ShoppingModel, modelFailureReason } from "./model";
import type { AgentEvent } from "./events";

type AgentModel = ConstructorParameters<typeof Agent>[0]["model"];

async function plan(opts: RunAgentOptions, model: ShoppingModel, span: SpanInput): Promise<PlannerOutput | null> {
  const started = Date.now();
  try {
    const res = await model.plan([
      { role: "system", content: PLANNER_PROMPT },
      ...(opts.history ?? []),
      { role: "user", content: opts.input.slice(0, 2000) },
    ], opts.signal);
    span.tokensIn = res.usage?.prompt_tokens;
    span.tokensOut = res.usage?.completion_tokens;
    const result = parsePlannerOutput(res.choices[0]?.message?.content ?? "");
    span.outputSummary = result.nextAction;
    return result;
  } catch (error) {
    span.status = "error";
    span.error = "Planner unavailable or returned an invalid plan";
    if (opts.signal?.aborted || error instanceof ModelUnavailable) throw error;
    return null;
  } finally {
    span.latencyMs = Date.now() - started;
  }
}

export type RunAgentOptions = {
  teamId: string;
  userId: string;
  input: string;
  history?: ChatMessage[];
  signal?: AbortSignal;
  model?: AgentModel;
  allowModelFallbacks?: boolean;
};

export async function* runAgent(opts: RunAgentOptions): AsyncGenerator<AgentEvent> {
  const cfg = getConfig();
  const runId = await startRun(opts.teamId, opts.input);
  const started = Date.now();
  let lastCancelCheck = 0;
  const queue: AgentEvent[] = [];
  const emit = (e: AgentEvent) => queue.push(e);
  const seenCalls = new Set<string>();
  const toolCounts = new Map<string, number>();
  const TOOL_BUDGET: Record<string, number> = {
    search_products: 3,
    get_offers: 4,
    get_reviews: 2,
    build_cart: 3,
    apply_coupon: 2,
    get_cart: 2,
    request_checkout: 2,
  };
  let eventCount = 0;
  const spans: SpanInput[] = [];
  const flushSpans = async () => {
    try {
      await recordSpans(spans);
    } catch {
      // traces are best-effort
    }
  };

  let budgetMinor: number | undefined;
  const invoke = async (name: ToolName, args: unknown) => {
    opts.signal?.throwIfAborted();
    const key = name + ":" + JSON.stringify(args);
    const used = toolCounts.get(name) ?? 0;
    const duplicate = seenCalls.has(key);
    if (duplicate || used >= TOOL_BUDGET[name]) {
      const code = duplicate ? "DUPLICATE_CALL" : "TOOL_BUDGET_EXCEEDED";
      const result = { outcome: "error", code, reason: "Use the earlier results or ask the user." };
      emit({ type: "tool", name, args, result, status: "error" });
      spans.push({ runId, type: "tool", name, status: "blocked", error: code });
      return result;
    }
    seenCalls.add(key);
    toolCounts.set(name, used + 1);
    emit({ type: "tool", name, args, status: "called" });
    const t0 = Date.now();
    try {
      const result = await dispatch(opts.teamId, opts.userId, name, args, { runId, budgetMinor });
      emit({ type: "tool", name, args, result, status: "ok" });
      spans.push({ runId, type: "tool", name, latencyMs: Date.now() - t0,
        outputSummary: Array.isArray(result) ? String(result.length) + " results" : undefined });
      if (name === "request_checkout") {
        const p = result as { pendingActionId: string; totalMinor: number; expiresAt: string };
        emit({ type: "approval", pendingActionId: p.pendingActionId, totalMinor: p.totalMinor, expiresAt: p.expiresAt });
        spans.push({ runId, type: "policy", name: "checkout.allowed", outputSummary: p.pendingActionId },
          { runId, type: "approval", name: "approval.requested", outputSummary: p.pendingActionId });
      }
      return result;
    } catch (e) {
      const blocked = e instanceof PolicyBlocked;
      const result = blocked
        ? { outcome: "blocked", code: e.code, reason: e.reason, checks: e.checks }
        : { outcome: "error", message: "Tool failed. Check the selection or try again." };
      if (blocked) {
        emit({ type: "policy", code: e.code, reason: e.reason, checks: e.checks });
        spans.push({ runId, type: "policy", name: "checkout.blocked", status: "blocked", error: e.code });
      }
      emit({ type: "tool", name, args, result, status: "error" });
      spans.push({ runId, type: "tool", name, latencyMs: Date.now() - t0,
        status: blocked ? "blocked" : "error", error: blocked ? e.code : result.message });
      return result;
    }
  };
  const makeTool = (name: ToolName) =>
    tool({
      name, description: toolDescriptions[name], parameters: argsSchemas[name],
      execute: async (args: unknown) => JSON.stringify(await invoke(name, args)),
    });

  const shopApi: ShopApi = {
    searchProducts: (a) => invoke("search_products", a ?? {}),
    getOffers: (id) => invoke("get_offers", { productId: id }),
    getReviews: (id) => invoke("get_reviews", { productId: id }),
    buildCart: (items) => invoke("build_cart", { items }),
    applyCoupon: (code) => invoke("apply_coupon", { code }),
    getCart: () => invoke("get_cart", {}),
    requestCheckout: () => invoke("request_checkout", {}),
  };

  const runCode = tool({
    name: "run_code",
    description:
      "Run a short program against the shop API. Only shop.<method>(...) calls are allowed; no imports, globals, files or network. Use it to chain several lookups in one step.",
    parameters: z.object({ source: z.string().min(1).max(4000) }),
    execute: async ({ source }: { source: string }) => {
      const t0 = Date.now();
      try {
        const r = await runProgram(source, shopApi, {
          maxCalls: LIMITS.maxCodeCalls,
          maxStatements: LIMITS.maxCodeStatements,
          timeoutMs: LIMITS.codeTimeoutMs,
        });
        emit({ type: "code", source, calls: r.calls, status: "ok" });
        spans.push({ runId, type: "code", name: "run_code", outputSummary: String(r.calls) + " shop calls", latencyMs: Date.now() - t0 });
        return JSON.stringify(r.result ?? null).slice(0, 4000);
      } catch {
        emit({ type: "code", source, calls: 0, status: "error" });
        spans.push({ runId, type: "code", name: "run_code", latencyMs: Date.now() - t0, status: "error", error: "Program failed" });
        return JSON.stringify({ outcome: "error", message: "Program failed. Use the individual shop tools." });
      }
    },
  });

  let modelPhase: "planning" | "streaming" = "planning";
  let modelFailureRecorded = false;
  try {
    yield { type: "run", runId };
    const model = opts.model ? undefined : new ShoppingModel(
      { model: cfg.llmModel, baseUrl: cfg.llmApiBase, apiKey: cfg.llmApiKey },
      opts.allowModelFallbacks === false ? [] : cfg.llmFallbacks,
      (endpoint, reason, nextEndpoint) => {
        modelFailureRecorded = nextEndpoint === undefined;
        const attempt = `Endpoint ${endpoint} failed during ${modelPhase}.`;
        spans.push({
          runId, type: "llm", status: "error", error: reason,
          name: nextEndpoint === undefined ? "model_request_failed" : "model_fallback",
          outputSummary: nextEndpoint === undefined ? attempt : `${attempt} Trying endpoint ${nextEndpoint}.`,
        });
      },
    );
    const planner: SpanInput = { runId, type: "llm", name: "planner" };
    if (model) spans.push(planner);
    const planned = model ? await plan(opts, model, planner) : null;
    modelPhase = "streaming";
    modelFailureRecorded = false;
    budgetMinor = deliveredBudget(opts.input, planned);
    if (planned) {
      yield { type: "plan", goal: planned.goal, constraints: planned.constraints, nextAction: planned.nextAction, rationale: planned.rationale };
    }
    const current = planned
      ? `${opts.input}

[Your initial plan: ${JSON.stringify(planned)}]`
      : opts.input;
    const agentInput = [
      ...(opts.history ?? []).map((m) => m.role === "user" ? user(m.content) : assistant(m.content)),
      user(current),
    ];
    const loopStart = Date.now();
    const agent = new Agent({
      name: "Countersign",
      instructions: SYSTEM_PROMPT,
      model: opts.model ?? model,
      tools: [...TOOL_NAMES.map(makeTool), runCode],
    });
    const runner = new Runner({ tracingDisabled: true });
    const streamed = await runner.run(agent, agentInput, {
      stream: true,
      maxTurns: LIMITS.maxTurns,
      signal: opts.signal,
    });
    let cancelledByServer = false;
    for await (const ev of streamed) {
      if (opts.signal?.aborted) break;
      if (Date.now() - lastCancelCheck > 8000) {
        lastCancelCheck = Date.now();
        try {
          const [row] = await getDb().select({ status: runs.status }).from(runs).where(eq(runs.id, runId)).limit(1);
          if (row?.status === "cancelled") {
            cancelledByServer = true;
            break;
          }
        } catch {
          // best-effort: a failed cancel check must never kill the run
        }
      }
      eventCount += 1;
      while (queue.length > 0) yield queue.shift()!;
      if (ev.type === "raw_model_stream_event") {
        const data = ev.data as { type?: string; delta?: string };
        if (data?.type === "output_text_delta" && data.delta) yield { type: "text", text: data.delta };
      }
    }
    while (queue.length > 0) yield queue.shift()!;
    const cancelled = Boolean(opts.signal?.aborted) || cancelledByServer;
    const usage = streamed.state.usage;
    const measured = usage.inputTokens + usage.outputTokens > 0;
    const tokensIn = measured ? usage.inputTokens : undefined;
    const tokensOut = measured ? usage.outputTokens : undefined;
    const total = (value?: number, planning?: number) =>
      value === undefined || (!opts.model && planning === undefined) ? undefined : value + (planning ?? 0);
    const loopMs = Date.now() - loopStart;
    const latencyMs = Date.now() - started;
    try {
      await finishRun(runId, {
        status: cancelled ? "cancelled" : "done",
        turns: eventCount,
        tokensIn: total(tokensIn, planner.tokensIn),
        tokensOut: total(tokensOut, planner.tokensOut),
        latencyMs,
        cancelReason: cancelled ? "user_stop" : undefined,
      });
    } catch {
      // a bookkeeping failure must not change the run's outcome
    }
    spans.push({
      runId,
      type: "llm",
      name: "agent_loop",
      tokensIn,
      tokensOut,
      latencyMs: loopMs,
      status: cancelled ? "blocked" : "ok",
    });
    await flushSpans();
    yield { type: "done", final: cancelled ? "Stopped." : String(streamed.finalOutput ?? "") };
  } catch (e) {
    while (queue.length > 0) yield queue.shift()!;
    const aborted = Boolean(opts.signal?.aborted) || /abort/i.test((e as Error).name + (e as Error).message);
    const message = e instanceof ModelUnavailable
      ? e.message : "The agent could not finish. Check pending receipts before retrying.";
    if (!aborted && !modelFailureRecorded) {
      spans.push({
        runId, type: "llm", name: "agent_failure", status: "error",
        error: modelFailureReason(e), outputSummary: `Agent failed during ${modelPhase}.`,
      });
    }
    if (aborted) yield { type: "done", final: "Stopped." };
    else yield { type: "error", message };
    try {
      await finishRun(runId, {
        status: aborted ? "cancelled" : "error",
        turns: eventCount,
        latencyMs: Date.now() - started,
        cancelReason: aborted ? "user_stop" : message.slice(0, 200),
      });
    } catch {
      // a bookkeeping failure must not hide the run error
    }
    await flushSpans();
  }
}

