"use client";

import { useEffect, useState } from "react";
import { TraceTree, type Span } from "@/components/trace-tree";
import { useJson } from "@/lib/client/use-json";

type Run = {
  id: string;
  goal: string;
  status: string;
  turns: number;
  latencyMs: number;
  createdAt: string;
};

export default function TracesPage() {
  const { data, error, loading } = useJson<{ runs: Run[] }>("/api/traces");
  const [selected, setSelected] = useState<string | null>(null);
  const [spans, setSpans] = useState<Span[]>([]);

  useEffect(() => {
    if (!selected) return;
    fetch(`/api/traces?runId=${selected}`)
      .then((r) => r.json())
      .then((d: { spans: Span[] }) => setSpans(d.spans))
      .catch(() => setSpans([]));
  }, [selected]);

  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Traces</h1>
      <p className="text-sm text-neutral-600">Agent runs, planner and model totals, tools and checkout decisions. Refresh after deciding a receipt.</p>
      {loading ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {data && data.runs.length === 0 ? <p className="text-sm text-neutral-500">No runs yet.</p> : null}
      <ul className="space-y-1">
        {(data?.runs ?? []).map((r) => (
          <li key={r.id}>
            <button
              onClick={() => setSelected(r.id)}
              className={`w-full rounded border p-2 text-left text-sm ${
                selected === r.id ? "border-neutral-900" : "border-neutral-200"
              }`}
            >
              <span className="font-mono text-xs">{r.id}</span>{" "}
              <span className="text-neutral-500">{r.status}</span>{" "}
              <span className="text-neutral-500">
                {r.turns} events · {r.latencyMs} ms
              </span>
              <div className="truncate text-neutral-600">{r.goal}</div>
            </button>
          </li>
        ))}
      </ul>
      {selected ? <TraceTree spans={spans} /> : null}
    </section>
  );
}
