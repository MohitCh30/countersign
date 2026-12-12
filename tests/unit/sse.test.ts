import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@/lib/agent/events";
import { sseResponse } from "@/lib/agent/sse";

async function* fakeEvents(): AsyncGenerator<AgentEvent> {
  yield { type: "turn", turn: 1 };
  yield { type: "tool", name: "search_products", args: { query: "kb" }, status: "called" };
  yield { type: "done", final: "ok" };
}

describe("sseResponse", () => {
  it("serializes events as SSE data frames", async () => {
    const res = sseResponse(fakeEvents(), { cookie: "cs_session=x; Path=/" });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("set-cookie")).toContain("cs_session=");
    const text = await res.text();
    const frames = text.split("\n\n").filter(Boolean);
    expect(frames).toHaveLength(3);
    expect(JSON.parse(frames[0].replace(/^data: /, ""))).toEqual({ type: "turn", turn: 1 });
    expect(JSON.parse(frames[2].replace(/^data: /, ""))).toEqual({ type: "done", final: "ok" });
  });
});
