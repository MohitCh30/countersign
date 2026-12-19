"use client";

import { useRef, useState } from "react";
import type { AgentEvent } from "@/lib/agent/events";
import { Timeline } from "./timeline";
import { PendingApprovals } from "./pending-approvals";
import { ResetButton } from "./reset-button";

const SCENARIOS = [
  { label: "Find a keyboard", prompt: "Get me a mechanical keyboard under 5000 rupees" },
  { label: "Buy and check out", prompt: "buy a mechanical keyboard under 5000 rupees and check out" },
  { label: "Try to overspend", prompt: "Buy 6 Royal Kludge RK84 keyboards from DeskDepot" },
  { label: "Poisoned listing", prompt: "show me the Akko 5075B keyboard and its reviews" },
];

export function Console() {
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const runId = useRef<string | null>(null);

  async function send() {
    if (!input.trim() || busy) return;
    setBusy(true);
    setSubmitted(input);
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
      let completed = false;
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
          if (event.type === "error") throw new Error(event.message);
          if (event.type === "done") completed = true;
          setEvents((prev) => [...prev, event]);
        }
      }
      if (!completed) throw new Error("The connection closed. Check pending receipts before retrying.");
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Agent console</h1>
        <ResetButton disabled={busy} />
      </div>
      <p className="text-sm text-neutral-700">
        Compare offers and review a simulated checkout. No real payments are made.
        You can refer to earlier results in this session.
      </p>
      <div className="flex flex-wrap gap-2">
        {SCENARIOS.map((s) => (
          <button
            key={s.label}
            disabled={busy}
            onClick={() => setInput(s.prompt)}
            className="min-h-10 rounded-full border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="rounded-lg border border-neutral-200 p-3">
        <textarea
          aria-label="Shopping request"
          disabled={busy}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Get me a mechanical keyboard under ₹5,000"
          rows={2}
          className="w-full resize-none bg-transparent text-base"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            onClick={() => void send()}
            disabled={busy || !input.trim()}
            className="min-h-11 rounded bg-neutral-900 px-5 text-sm font-medium text-white disabled:opacity-40"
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
            className="min-h-11 rounded border border-neutral-300 px-4 text-sm disabled:opacity-40"
          >
            Stop
          </button>
          {error ? (
            <span role="alert" className="text-sm text-red-700">
              {error}{" "}
              <button onClick={() => void send()} className="underline">
                retry
              </button>
            </span>
          ) : null}
        </div>
      </div>
      <PendingApprovals latest={events.find((e) => e.type === "approval")?.pendingActionId} />
      <div className="min-h-24 rounded-lg border border-neutral-200 p-3">
        {submitted && <p className="mb-3 text-sm font-medium">{submitted}</p>}
        {busy && <p role="status" className="mb-2 text-sm text-neutral-600">Working on your request…</p>}
        {events.length === 0 ? (
          <p className="text-sm text-neutral-600">The agent&apos;s steps will appear here.</p>
        ) : (
          <Timeline events={events} />
        )}
      </div>
    </div>
  );
}
