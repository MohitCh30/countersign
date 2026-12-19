import type { traces } from "@/lib/db/schema";

export type Span = typeof traces.$inferSelect;

const badge: Record<Span["type"], string> = {
  llm: "bg-sky-100 text-sky-800",
  tool: "bg-emerald-100 text-emerald-800",
  code: "bg-violet-100 text-violet-800",
  policy: "bg-amber-100 text-amber-800",
  approval: "bg-rose-100 text-rose-800",
};

export function TraceTree({ spans }: { spans: Span[] }) {
  if (spans.length === 0) return <p className="text-sm text-neutral-500">No spans yet.</p>;
  return (
    <ol className="space-y-2">
      {spans.map((s) => (
        <li key={s.id} className="rounded border border-neutral-200 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${badge[s.type]}`}>{s.type}</span>
            <span className="font-mono">{s.name}</span>
            <span className="ml-auto text-xs text-neutral-500">
              {s.latencyMs} ms · {s.status}
              {s.type === "llm" && (s.tokensIn == null || s.tokensOut == null
                ? " · token usage unknown" : ` · ${s.tokensIn + s.tokensOut} tokens`)}
            </span>
          </div>
          {s.inputSummary ? (
            <p className="mt-1 truncate text-xs text-neutral-600">in: {s.inputSummary}</p>
          ) : null}
          {s.outputSummary ? (
            <p className="mt-1 truncate text-xs text-neutral-600">out: {s.outputSummary}</p>
          ) : null}
          {s.error ? <p className="mt-1 text-xs text-red-600">{s.error}</p> : null}
        </li>
      ))}
    </ol>
  );
}
