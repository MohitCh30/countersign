"use client";

import type { AgentEvent } from "@/lib/agent/events";
import { ComparisonTable, type OfferUI } from "./comparison-table";
import { ProductCards, type ProductSummaryUI } from "./product-card";

type Row =
  | { kind: "event"; event: Exclude<AgentEvent, { type: "text" }> }
  | { kind: "text"; text: string };

function coalesce(events: AgentEvent[]): Row[] {
  const rows: Row[] = [];
  for (const e of events) {
    if (e.type === "text") {
      const last = rows.at(-1);
      if (last?.kind === "text") last.text += e.text;
      else rows.push({ kind: "text", text: e.text });
    } else {
      rows.push({ kind: "event", event: e });
    }
  }
  return rows;
}

export function Timeline({ events }: { events: AgentEvent[] }) {
  const rows = coalesce(events);
  const streamedText = rows.some((r) => r.kind === "text");
  return (
    <ol className="space-y-2">
      {rows.map((r, i) =>
        r.kind === "text" ? (
          <li key={i} className="whitespace-pre-wrap text-sm">
            {r.text}
          </li>
        ) : (
          <li key={i}>
            <RenderEvent e={r.event} streamedText={streamedText} />
          </li>
        ),
      )}
    </ol>
  );
}

function ToolUI({ name, result }: { name: string; result: unknown }) {
  if (!Array.isArray(result) || result.length === 0) return null;
  const first = result[0] as Record<string, unknown>;
  if (name === "search_products" && "minPriceMinor" in first) {
    return (
      <div className="mt-2">
        <ProductCards items={result as ProductSummaryUI[]} />
      </div>
    );
  }
  if (name === "get_offers" && "merchant" in first && "priceMinor" in first) {
    return (
      <div className="mt-2">
        <div className="overflow-x-auto"><ComparisonTable offers={result as OfferUI[]} /></div>
      </div>
    );
  }
  return null;
}

function Json({ value }: { value: unknown }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-neutral-500">details</summary>
      <pre className="mt-1 max-h-56 overflow-auto rounded bg-neutral-100 p-2 text-xs text-neutral-900">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

function RenderEvent({
  e,
  streamedText,
}: {
  e: Exclude<AgentEvent, { type: "text" }>;
  streamedText: boolean;
}) {
  switch (e.type) {
    case "plan":
      return (
        <div className="rounded border border-sky-200 bg-sky-50 p-2 text-sm">
          <span className="text-xs font-medium uppercase text-sky-700">plan</span>
          <p className="mt-1">{e.goal}</p>
          {e.constraints.length > 0 ? (
            <p className="text-xs text-neutral-600">constraints: {e.constraints.join(", ")}</p>
          ) : null}
          <p className="text-xs text-neutral-500">next: {e.nextAction} - {e.rationale}</p>
        </div>
      );
    case "turn":
      return <p className="text-xs uppercase tracking-wide text-neutral-400">step {e.turn}</p>;
    case "tool":
      return (
        <div
          className={`rounded border p-2 text-sm ${
            e.status === "error" ? "border-red-300 bg-red-50" : "border-neutral-200"
          }`}
        >
          <span className="font-mono font-medium">{e.name}</span>{" "}
          <span className="text-xs text-neutral-500">{e.status}</span>
          {e.status === "ok" ? <ToolUI name={e.name} result={e.result} /> : null}
          <Json value={{ args: e.args, result: e.result }} />
        </div>
      );
    case "code":
      return (
        <div className="rounded border border-violet-200 bg-violet-50 p-2 text-sm">
          <span className="font-medium">code mode</span>{" "}
          <span className="text-xs text-neutral-500">
            {e.status} · {e.calls} calls
          </span>
          <Json value={e.source} />
        </div>
      );
    case "policy":
      return (
        <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
          <span className="font-medium">policy blocked:</span> {e.code} - {e.reason}
          {e.checks && e.checks.length > 0 ? (
            <table className="mt-2 w-full text-left text-xs">
              <thead className="text-neutral-500">
                <tr>
                  <th className="py-1">Rule</th>
                  <th>Detail</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {e.checks.map((c, i) => (
                  <tr key={i} className={c.pass ? "" : "font-semibold text-red-700"}>
                    <td className="py-0.5 font-mono">{c.rule}</td>
                    <td className="font-mono">{c.detail}</td>
                    <td>{c.pass ? "pass" : "BLOCK"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>
      );
    case "approval":
      return <p className="text-sm">Requested human review for receipt {e.pendingActionId}.</p>;
    case "done":
      if (streamedText && e.final !== "Stopped.") {
        return <p className="text-xs uppercase tracking-wide text-neutral-400">run complete</p>;
      }
      return <p className="text-sm font-medium text-emerald-700">{e.final || "Done."}</p>;
    case "error":
      return <p className="text-sm font-medium text-red-600">{e.message}</p>;
  }
}
