import { Agent, Runner, setDefaultOpenAIClient, setOpenAIAPI, setTracingDisabled, tool } from "@openai/agents";
import OpenAI from "openai";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getConfig } from "../config";
import { getDb } from "../db/client";
import { runs } from "../db/schema";
import { runProgram, type ShopApi } from "../code/interpreter";
import { finishRun, recordSpans, startRun, type SpanInput } from "../trace";
import { PolicyBlocked } from "../shop/orders";
import { argsSchemas, dispatch, TOOL_NAMES, type ToolName } from "./tools";
import { PLANNER_PROMPT, parsePlannerOutput, SYSTEM_PROMPT, type PlannerOutput } from "./prompt";
import { LIMITS } from "./limits";
import type { AgentEvent } from "./events";

type AgentModel = ConstructorParameters<typeof Agent>[0]["model"];

const toolDescriptions: Record<ToolName, string> = {
  search_products: "Search the product catalog by text, category or max price (minor units). Valid categories: electronics, furniture, accessories. Omit category unless sure.",
  get_offers: "List merchant offers (price, shipping, stock) for one product id.",
  get_reviews: "Read a few reviews for one product id.",
  build_cart: "Replace the cart with the given offer ids and quantities.",
  apply_coupon: "Apply a coupon code to the cart.",
  get_cart: "Read the current cart with server-computed totals.",
  request_checkout: "Ask for checkout. This only creates a pending human approval; it does not pay.",
};

const retryingFetch: typeof fetch = async (input, init) => {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fetch(input, init);
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw lastError;
};

async function plan(input: string): Promise<PlannerOutput | null> {
  try {
    const cfg = getConfig();
    const client = new OpenAI({ apiKey: cfg.llmApiKey, baseURL: cfg.llmApiBase, fetch: retryingFetch });
    const res = await client.chat.completions.create({
      model: cfg.llmModel,
      messages: [
        { role: "system", content: PLANNER_PROMPT },
        { role: "user", content: input.slice(0, 2000) },
      ],
      max_tokens: 300,
    });
    return parsePlannerOutput(res.choices[0]?.message?.content ?? "");
  } catch {
    return null;
  }
}

export type RunAgentOptions = {
  teamId: string;
  userId: string;
  input: string;
  history?: string;
  signal?: AbortSignal;
  model?: AgentModel;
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

  const makeTool = (name: ToolName) =>
    tool({
      name,
      description: toolDescriptions[name],
      parameters: argsSchemas[name],
      execute: async (args: unknown) => {
        const callKey = `${name}:${JSON.stringify(args)}`;
        if (seenCalls.has(callKey)) {
          const dup = { outcome: "error", code: "DUPLICATE_CALL", reason: `${name} was already called with these arguments; use the earlier result.` };
          emit({ type: "tool", name, args, result: dup, status: "error" });
          return JSON.stringify(dup);
        }
        seenCalls.add(callKey);
        const used = toolCounts.get(name) ?? 0;
        if (used >= (TOOL_BUDGET[name] ?? 2)) {
          const over = { outcome: "error", code: "TOOL_BUDGET_EXCEEDED", reason: `${name} was used ${used} times. Stop calling it: summarise what you have, or request_checkout if the cart is ready.` };
          emit({ type: "tool", name, args, result: over, status: "error" });
          return JSON.stringify(over);
        }
        toolCounts.set(name, used + 1);
        emit({ type: "tool", name, args, status: "called" });
        const t0 = Date.now();
        try {
          const result = await dispatch(opts.teamId, opts.userId, name, args);
          emit({ type: "tool", name, args, result, status: "ok" });
          spans.push({ runId, type: "tool", name, inputSummary: JSON.stringify(args), outputSummary: JSON.stringify(result), latencyMs: Date.now() - t0 });
          if (name === "request_checkout") {
            const p = result as { pendingActionId: string; totalMinor: number; expiresAt: string };
            emit({ type: "approval", pendingActionId: p.pendingActionId, totalMinor: p.totalMinor, expiresAt: p.expiresAt });
          }
          return JSON.stringify(result);
        } catch (e) {
          const payload =
            e instanceof PolicyBlocked
              ? { outcome: "blocked", code: e.code, reason: e.reason, checks: e.checks }
              : { outcome: "error", message: (e as Error).message };
          if (e instanceof PolicyBlocked) emit({ type: "policy", code: e.code, reason: e.reason, checks: e.checks });
          emit({ type: "tool", name, args, result: payload, status: "error" });
          spans.push({ runId, type: "tool", name, inputSummary: JSON.stringify(args), outputSummary: JSON.stringify(payload), latencyMs: Date.now() - t0, status: e instanceof PolicyBlocked ? "blocked" : "error", error: payload.outcome === "blocked" ? payload.reason : payload.message });
          return JSON.stringify(payload);
        }
      },
    });

  const shopApi: ShopApi = {
    searchProducts: (a) => dispatch(opts.teamId, opts.userId, "search_products", a),
    getOffers: (id) => dispatch(opts.teamId, opts.userId, "get_offers", { productId: id }),
    getReviews: (id) => dispatch(opts.teamId, opts.userId, "get_reviews", { productId: id }),
    buildCart: (items) => dispatch(opts.teamId, opts.userId, "build_cart", { items }),
    applyCoupon: (code) => dispatch(opts.teamId, opts.userId, "apply_coupon", { code }),
    getCart: () => dispatch(opts.teamId, opts.userId, "get_cart", {}),
    requestCheckout: () => dispatch(opts.teamId, opts.userId, "request_checkout", {}),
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
        spans.push({ runId, type: "code", name: "run_code", inputSummary: source, outputSummary: JSON.stringify(r.result).slice(0, 500), latencyMs: Date.now() - t0 });
        return JSON.stringify(r.result ?? null).slice(0, 4000);
      } catch (e) {
        emit({ type: "code", source, calls: 0, status: "error" });
        spans.push({ runId, type: "code", name: "run_code", inputSummary: source, latencyMs: Date.now() - t0, status: "error", error: (e as Error).message });
        return JSON.stringify({ outcome: "error", message: (e as Error).message });
      }
    },
  });

  const agent = new Agent({
    name: "Countersign",
    instructions: SYSTEM_PROMPT,
    model: opts.model ?? cfg.llmModel,
    tools: [...TOOL_NAMES.map(makeTool), runCode],
  });

  setTracingDisabled(true);
  if (!opts.model) {
    setOpenAIAPI("chat_completions");
    setDefaultOpenAIClient(new OpenAI({ apiKey: cfg.llmApiKey, baseURL: cfg.llmApiBase, fetch: retryingFetch }));
  }

  try {
    yield { type: "run", runId };
    const planned = opts.model ? null : await plan(opts.input);
    if (planned) {
      yield { type: "plan", goal: planned.goal, constraints: planned.constraints, nextAction: planned.nextAction, rationale: planned.rationale };
      spans.push({ runId, type: "llm", name: "planner", inputSummary: opts.input, outputSummary: JSON.stringify(planned) });
    }
    const agentInput = planned
      ? `${opts.input}

[Your initial plan: ${JSON.stringify(planned)}]`
      : opts.input;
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
    const usage = (
      streamed.state as { usage?: { inputTokens?: number; outputTokens?: number } }
    ).usage;
    const tokensIn = usage?.inputTokens ?? 0;
    const tokensOut = usage?.outputTokens ?? 0;
    const latencyMs = Date.now() - started;
    yield { type: "done", final: cancelled ? "Stopped." : String(streamed.finalOutput ?? "") };
    try {
      await finishRun(runId, {
        status: cancelled ? "cancelled" : "done",
        turns: eventCount,
        tokensIn,
        tokensOut,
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
      inputSummary: opts.input,
      tokensIn,
      tokensOut,
      latencyMs,
      status: cancelled ? "blocked" : "ok",
    });
    try {
      await recordSpans(spans);
    } catch {
      // traces are best-effort
    }
  } catch (e) {
    while (queue.length > 0) yield queue.shift()!;
    const aborted = Boolean(opts.signal?.aborted) || /abort/i.test((e as Error).name + (e as Error).message);
    const cause = (e as { cause?: unknown }).cause;
    const message = `${(e as Error).name}: ${(e as Error).message}${cause ? ` (${String(cause).slice(0, 160)})` : ""}`;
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
  }
}

