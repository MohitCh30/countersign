import { OpenAIChatCompletionsModel, type Model, type ModelRequest } from "@openai/agents";
import OpenAI from "openai";
import type { LlmEndpoint } from "../config";

export class ModelUnavailable extends Error {
  constructor() {
    super("The shopping assistant is temporarily unavailable. Check pending receipts and try again shortly.");
  }
}

function unavailable(error: unknown): boolean {
  if (error instanceof OpenAI.APIConnectionError) return true;
  if (!(error instanceof OpenAI.APIError)) return false;
  const { status, code } = error;
  return status === 404 || status === 408 || status === 429
    || (status !== undefined && status >= 500 && status < 600)
    || (status === 400 && (code === "model_not_found" || error.message.includes("DEGRADED function cannot be invoked")));
}

function connect({ baseUrl, apiKey, model }: LlmEndpoint) {
  const client = new OpenAI({ baseURL: baseUrl, apiKey, maxRetries: 0, timeout: 20_000 });
  return { client, model, adapter: new OpenAIChatCompletionsModel(client, model) };
}

export class ShoppingModel implements Model {
  private readonly targets: ReturnType<typeof connect>[];
  private index = 0;

  constructor(primary: LlmEndpoint, fallbacks: LlmEndpoint[], private readonly switched: (from: number, to: number) => void) {
    this.targets = [primary, ...fallbacks].map(connect);
  }

  private next(error: unknown, signal?: AbortSignal, streamed = false) {
    signal?.throwIfAborted();
    if (!unavailable(error)) throw error;
    if (streamed || this.index + 1 >= this.targets.length) throw new ModelUnavailable();
    this.index += 1;
    this.switched(this.index, this.index + 1);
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
      try {
        for await (const event of this.targets[this.index].adapter.getStreamedResponse(request)) {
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
