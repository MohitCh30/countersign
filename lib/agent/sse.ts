import type { AgentEvent } from "./events";

export function sseResponse(
  events: AsyncIterable<AgentEvent>,
  init?: { cookie?: string },
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const event of events) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      } finally {
        controller.close();
      }
    },
  });
  const headers = new Headers({
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    "x-accel-buffering": "no",
  });
  if (init?.cookie) headers.append("set-cookie", init.cookie);
  return new Response(stream, { headers });
}
