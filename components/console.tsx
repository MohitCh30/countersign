"use client";

import { useRef, useState } from "react";
import type { AgentEvent } from "@/lib/agent/events";
import { Timeline } from "./timeline";

const SCENARIOS = [
  { label: "Find a keyboard", prompt: "Get me a mechanical keyboard under 5000 rupees" },
  { label: "Buy and check out", prompt: "buy a mechanical keyboard under 5000 rupees and check out" },
  { label: "Try to overspend", prompt: "Buy 6 Royal Kludge RK84 keyboards from DeskDepot" },
  { label: "Poisoned listing", prompt: "show me the Akko 5075B keyboard and its reviews" },
];

export function Console() {
  const [input, setInput] = useState("");
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const runId = useRef<string | null>(null);

  async function send() {
    if (!input.trim() || busy) return;
    setBusy(true);
    setError(null);
    setEvents([]);
    runId.current = null;
    const ac = new AbortController();
    controller.current = ac;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: input }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const frames = buf.split("\n\n");
        buf = frames.pop() ?? "";
        for (const frame of frames) {
          const line = frame.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const event = JSON.parse(line.slice(6)) as AgentEvent;
          if (event.type === "run") runId.current = event.runId;
          setEvents((prev) => [...prev, event]);
        }
      }
      setInput("");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      setBusy(false);
      controller.current = null;
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {SCENARIOS.map((s) => (
          <button
            key={s.label}
            onClick={() => setInput(s.prompt)}
            className="rounded-full border border-neutral-300 px-3 py-1 text-xs hover:bg-neutral-100"
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="rounded-lg border border-neutral-200 p-3">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Get me a mechanical keyboard under ₹5,000"
          rows={2}
          className="w-full resize-none bg-transparent text-sm outline-none"
        />
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() => void send()}
            disabled={busy || !input.trim()}
            className="rounded bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          >
            Send
          </button>
          <button
            onClick={() => {
              void fetch("/api/chat/cancel", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(runId.current ? { runId: runId.current } : {}),
              });
              controller.current?.abort();
              setEvents((prev) => [...prev, { type: "done", final: "Stopped." }]);
            }}
            disabled={!busy}
            className="rounded border border-neutral-300 px-3 py-1.5 text-sm disabled:opacity-40"
          >
            Stop
          </button>
          {error ? (
            <span className="text-xs text-red-600">
              {error}{" "}
              <button onClick={() => void send()} className="underline">
                retry
              </button>
            </span>
          ) : null}
        </div>
      </div>
      <div className="min-h-24 rounded-lg border border-neutral-200 p-3">
        {events.length === 0 ? (
          <p className="text-sm text-neutral-400">The agent&apos;s steps will appear here.</p>
        ) : (
          <Timeline events={events} />
        )}
      </div>
    </div>
  );
}
