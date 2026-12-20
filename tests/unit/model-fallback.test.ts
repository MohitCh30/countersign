import { afterEach, describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import type { AgentEvent } from "@/lib/agent/events";
import { runAgent } from "@/lib/agent/runner";

const { dispatch, finishRun, recordSpans } = vi.hoisted(() => ({
  dispatch: vi.fn(), finishRun: vi.fn(), recordSpans: vi.fn(),
}));
vi.mock("@/lib/trace", () => ({ startRun: async () => "run_fixture", finishRun, recordSpans }));
vi.mock("@/lib/db/client", () => ({ getDb() { throw new Error("No database in this test"); } }));
vi.mock("@/lib/agent/tools", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/agent/tools")>(), dispatch,
}));
vi.mock("@/lib/config", () => ({
  getConfig: () => ({
    llmModel: "primary",
    llmApiBase: "https://nvidia.example/v1",
    llmApiKey: "nvidia-fixture-key",
    llmFallbacks: [
      { model: "secondary", baseUrl: "https://nvidia.example/v1", apiKey: "nvidia-fixture-key" },
      { model: "last", baseUrl: "https://other.example/v1", apiKey: "other-fixture-key" },
    ],
  }),
}));

const plan = {
  goal: "Buy a keyboard", constraints: [], nextAction: "checkout", rationale: "User asked to buy",
};
const header = { id: "completion", created: 1, model: "fixture" };
const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };

function planningResponse() {
  return Response.json({ ...header, object: "chat.completion", usage, choices: [
    { index: 0, message: { role: "assistant", content: JSON.stringify(plan) }, finish_reason: "stop" },
  ] });
}

function frame(chunk: object) {
  return "data: " + JSON.stringify({ ...header, object: "chat.completion.chunk", ...chunk }) + "\n\n";
}

function streamedReply(delta: object, finishReason = "stop") {
  return new Response(
    frame({ choices: [{ index: 0, delta, finish_reason: null }] }) +
    frame({ choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }) +
    frame({ choices: [], usage }) + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
}

const degraded = () => Response.json({
  status: 400, title: "Bad Request", detail: "Function id 'fixture': DEGRADED function cannot be invoked",
}, { status: 400 });

type ModelCall = {
  model: string;
  stream?: boolean;
  messages: { role: string; tool_call_id?: string; content?: string }[];
};

function fakeProvider(reply: (call: ModelCall, origin: string, authorization: string | null) => Response) {
  const fetch = vi.fn(async (url: string, init: RequestInit) =>
    reply(JSON.parse(String(init.body)), new URL(url).origin, new Headers(init.headers).get("authorization")));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

async function collect(opts: { signal?: AbortSignal; allowModelFallbacks?: boolean } = {}) {
  const events: AgentEvent[] = [];
  for await (const event of runAgent({ input: "Buy a keyboard", userId: "u", teamId: "t", ...opts })) {
    events.push(event);
  }
  return events;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("chat model failover", () => {
  it("skips degraded NVIDIA inference, then switches a later turn without repeating checkout", async () => {
    dispatch.mockResolvedValueOnce({
      pendingActionId: "receipt_1", totalMinor: 449900, expiresAt: "2030-01-01T00:00:00.000Z",
    });
    const visited: string[] = [];
    fakeProvider((req, origin, authorization) => {
      visited.push(req.model);
      expect(authorization).toBe("Bearer " + (origin === "https://nvidia.example" ? "nvidia-fixture-key" : "other-fixture-key"));
      if (req.model === "primary") return degraded();
      if (!req.stream) return planningResponse();
      const priorTool = req.messages.find((m) => m.role === "tool");
      if (req.model === "secondary") {
        if (priorTool) return Response.json({ error: { message: "Quota exhausted" } }, { status: 429 });
        return streamedReply({ role: "assistant", tool_calls: [{
          index: 0, id: "checkout_1", type: "function", function: { name: "request_checkout", arguments: "{}" },
        }] }, "tool_calls");
      }
      expect(priorTool?.tool_call_id).toBe("checkout_1");
      expect(priorTool?.content).toContain("receipt_1");
      return streamedReply({ role: "assistant", content: "Review your pending receipt." });
    });

    const events = await collect();
    expect(events.at(-1)).toEqual({ type: "done", final: "Review your pending receipt." });
    expect(visited).toEqual(["primary", "secondary", "secondary", "secondary", "last"]);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.type === "approval")).toHaveLength(1);
    expect(recordSpans.mock.calls[0][0].filter((s: { name: string }) => s.name === "model_fallback")).toHaveLength(2);
  });

  it("continues after NVIDIA degrades and the planning backup rejects the tool request", async () => {
    const calls: string[] = [];
    const privateMessage = "Provider payload containing a synthetic private value";
    fakeProvider((req) => {
      calls.push(req.model);
      if (req.model === "primary") return degraded();
      if (!req.stream) return planningResponse();
      if (req.model === "last") return streamedReply({ role: "assistant", content: "Backup response." });
      return Response.json({
        error: { message: privateMessage, code: "invalid_request_error", param: "tools" },
      }, { status: 400 });
    });
    const events = await collect();
    expect(calls).toEqual(["primary", "secondary", "secondary", "last"]);
    expect(events.at(-1)).toEqual({ type: "done", final: "Backup response." });
    expect(recordSpans).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({
      name: "model_fallback", status: "error", outputSummary: "Endpoint 2 failed during streaming. Trying endpoint 3.",
      error: "Provider request failed (HTTP 400, invalid_request_error, field tools)",
    })]));
    expect(JSON.stringify({ events, spans: recordSpans.mock.calls })).not.toContain(privateMessage);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not switch providers for an explicit content policy rejection", async () => {
    const upstream = fakeProvider((req) => req.stream
      ? Response.json({ error: { code: "content_policy_violation", message: "Rejected" } }, { status: 400 })
      : planningResponse());
    const events = await collect();
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toMatchObject({ type: "error" });
  });

  it("switches after an upstream stream rejects a request before showing text", async () => {
    const upstream = fakeProvider((req) => {
      if (!req.stream) return planningResponse();
      if (req.model !== "primary") return streamedReply({ role: "assistant", content: "Backup response." });
      return new Response(
        frame({ choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] }) +
        'data: {"error":{"code":503,"message":"No available model"}}\n\n',
        { headers: { "content-type": "text/event-stream" } },
      );
    });
    const events = await collect();
    expect(events.at(-1)).toEqual({ type: "done", final: "Backup response." });
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("shows a friendly error when all providers are unavailable", async () => {
    const upstream = fakeProvider(() => degraded());
    const events = await collect();
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(events.at(-1)).toMatchObject({ type: "error", message: expect.stringContaining("temporarily unavailable") });
    expect(JSON.stringify(events)).not.toContain("DEGRADED");
    expect(finishRun).toHaveBeenCalledWith("run_fixture", expect.objectContaining({ status: "error" }));
  });

  it("does not start another model after the current stream has emitted text", async () => {
    const upstream = fakeProvider((req) => {
      if (!req.stream) return planningResponse();
      let started = false;
      return new Response(new ReadableStream({
        pull(controller) {
          if (started) return controller.error(new OpenAI.APIConnectionError({ message: "Disconnected" }));
          started = true;
          controller.enqueue(new TextEncoder().encode(frame({ choices: [{
            index: 0, delta: { role: "assistant", content: "Checking the catalogue." }, finish_reason: null,
          }] })));
        },
      }, { highWaterMark: 0 }), { headers: { "content-type": "text/event-stream" } });
    });

    const events = await collect();
    expect(events).toContainEqual({ type: "text", text: "Checking the catalogue." });
    expect(events.at(-1)).toMatchObject({ type: "error", message: expect.stringContaining("temporarily unavailable") });
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("stops trying routes on cancellation and keeps live evaluations on their selected model", async () => {
    const controller = new AbortController();
    const upstream = fakeProvider(() => { controller.abort(); return degraded(); });
    expect((await collect({ signal: controller.signal })).at(-1)).toEqual({ type: "done", final: "Stopped." });
    expect(upstream).toHaveBeenCalledTimes(1);
    const evalProvider = fakeProvider(() => degraded());
    expect((await collect({ allowModelFallbacks: false })).at(-1)).toMatchObject({ type: "error" });
    expect(evalProvider).toHaveBeenCalledTimes(1);
  });
});
