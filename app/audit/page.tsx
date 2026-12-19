"use client";

import { useJson } from "@/lib/client/use-json";

type AuditEvent = {
  id: number;
  actor: string;
  action: string;
  outcome: string;
  reason: string | null;
  createdAt: string;
};

const tone: Record<string, string> = {
  allowed: "text-emerald-700",
  blocked: "text-red-600",
  proposed: "text-sky-700",
};

export default function AuditPage() {
  const { data, error, loading } = useJson<AuditEvent[]>("/api/audit");
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Audit trail</h1>
      <p className="text-sm text-neutral-600">Events written by the server, independent of the agent (append-only by application convention).</p>
      {loading ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {data && data.length === 0 ? <p className="text-sm text-neutral-500">Nothing yet.</p> : null}
      <ul className="divide-y divide-neutral-100 text-sm">
        {(data ?? []).map((e) => (
          <li key={e.id} className="flex flex-wrap gap-x-3 gap-y-1 py-2">
            <span className="w-40 font-mono text-xs text-neutral-500">
              {new Date(e.createdAt).toISOString().slice(11, 19)}
            </span>
            <span className="w-20 text-xs uppercase text-neutral-500">{e.actor}</span>
            <span className="font-mono">{e.action}</span>
            <span className={`font-medium ${tone[e.outcome] ?? ""}`}>{e.outcome}</span>
            {e.reason ? <span className="text-neutral-500">{e.reason}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
