import { OpenAIChatCompletionsModel, type Model, type ModelRequest, type StreamEvent } from "@openai/agents";
import OpenAI, { type APIError } from "openai";
import type { LlmEndpoint } from "../config";

const errorCodes = new Set([
  "tool_use_failed", "invalid_request_error", "model_not_found", "rate_limit_exceeded",
  "context_length_exceeded", "invalid_api_key", "insufficient_quota",
]);
const policyErrorCodes = new Set(["content_filter", "content_policy_violation", "safety_violation"]);
const endpointRejectionStatuses = new Set([400, 401, 402, 403, 404, 408, 422, 429]);
const requestFields = new Set([
  "model", "messages", "tools", "tool_choice", "parallel_tool_calls", "stream_options",
  "max_tokens", "response_format", "reasoning_effort",
]);
const errorNames = new Set([
  "TypeError", "SyntaxError", "UserError", "ModelBehaviorError",
  "ModelTimeoutError", "MaxTurnsExceededError", "InvalidToolInputError",
]);

export function modelFailureReason(error: unknown): string {
  if (error instanceof OpenAI.APIConnectionTimeoutError) return "Provider connection timed out";
  if (error instanceof OpenAI.APIConnectionError) return "Provider connection failed";
  if (error instanceof OpenAI.APIError) {
    const { status, code, param } = error;
    if (status === 400 && error.message.includes("DEGRADED function cannot be invoked")) {
      return "NVIDIA function degraded (HTTP 400)";
    }
    // Provider error bodies can include prompt content, credentials or URLs.
    const streamStatus = status === undefined ? providerStatus(error) : undefined;
    const detail = [status !== undefined && `HTTP ${status}`,
      streamStatus !== undefined && `stream status ${streamStatus}`,
      code && errorCodes.has(code) && code, param && requestFields.has(param) && `field ${param}`]
      .filter(Boolean).join(", ");
    return detail ? `Provider request failed (${detail})` : "Provider request failed";
  }
  return error instanceof Error && errorNames.has(error.name) ? error.name : "Agent execution failed";
}

export class ModelUnavailable extends Error {
  constructor() {
    super("The shopping assistant is temporarily unavailable. Check pending receipts and try again shortly.");
  }
}

function providerStatus(error: APIError): number | undefined {
  if (error.status !== undefined) return error.status;
  // An OpenAI-compatible endpoint may return HTTP 200, then send an SSE error.
  const code: unknown = error.code;
  if ((typeof code === "number" || typeof code === "string") && /^[45]\d\d$/.test(String(code))) {
    return Number(code);
  }
  return undefined;
}

function unavailable(error: unknown): boolean {
  if (error instanceof OpenAI.APIConnectionError) return true;
  if (!(error instanceof OpenAI.APIError)) return false;
  if (error.code && policyErrorCodes.has(error.code)) return false;
  const status = providerStatus(error);
  return status !== undefined && (endpointRejectionStatuses.has(status) || (status >= 500 && status < 600));
}

function connect({ baseUrl, apiKey, model }: LlmEndpoint) {
  const client = new OpenAI({ baseURL: baseUrl, apiKey, maxRetries: 0, timeout: 20_000 });
  return { client, model, adapter: new OpenAIChatCompletionsModel(client, model) };
}

export class ShoppingModel implements Model {
  private readonly targets: ReturnType<typeof connect>[];
  private index = 0;

  constructor(
    primary: LlmEndpoint,
    fallbacks: LlmEndpoint[],
    private readonly reportFailure: (endpoint: number, reason: string, nextEndpoint?: number) => void,
  ) {
    this.targets = [primary, ...fallbacks].map(connect);
  }

  private next(error: unknown, signal?: AbortSignal, streamed = false) {
    signal?.throwIfAborted();
    const canRetry = unavailable(error);
    const canSwitch = canRetry && !streamed && this.index + 1 < this.targets.length;
    this.reportFailure(this.index + 1, modelFailureReason(error), canSwitch ? this.index + 2 : undefined);
    if (!canRetry) throw error;
    if (!canSwitch) throw new ModelUnavailable();
    this.index += 1;
  }

  private async request<T>(send: (target: ReturnType<typeof connect>) => Promise<T>, signal?: AbortSignal): Promise<T> {
    for (;;) {
      signal?.throwIfAborted();
      try {
        return await send(this.targets[this.index]);
      } catch (error) {
        this.next(error, signal);
      }
    }
  }

  plan(messages: OpenAI.Chat.ChatCompletionMessageParam[], signal?: AbortSignal) {
    return this.request(({ client, model }) =>
      client.chat.completions.create({ model, messages, max_tokens: 300 }, { signal }), signal);
  }

  getResponse(request: ModelRequest) {
    return this.request(({ adapter }) => adapter.getResponse(request), request.signal);
  }

  async *getStreamedResponse(request: ModelRequest) {
    for (;;) {
      request.signal?.throwIfAborted();
      let streamed = false;
      let start: StreamEvent | undefined;
      try {
        for await (const event of this.targets[this.index].adapter.getStreamedResponse(request)) {
          if (!streamed && (event.type === "response_started" || event.type === "model")) {
            // The SDK emits metadata and raw chunks before any text or completed tool call.
            if (event.type === "response_started") start = event;
            continue;
          }
          if (start) {
            yield start;
            start = undefined;
          }
          streamed = true;
          yield event;
        }
        return;
      } catch (error) {
        // The runner may already have consumed output from this turn.
        this.next(error, request.signal, streamed);
      }
    }
  }
}
