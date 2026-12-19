"use client";

import { useJson } from "@/lib/client/use-json";

type Rule = { key: string; value: unknown };

export default function PolicyPage() {
  const { data, error, loading } = useJson<Rule[]>("/api/policy");
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Policy</h1>
      <p className="text-sm text-neutral-600">
        The server checks quantities per offer and the daily budget in UTC. Amounts are in paise.
      </p>
      {loading ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <table className="w-full text-left text-sm">
        <thead className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
          <tr>
            <th className="py-2">Rule</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {(data ?? []).map((r) => (
            <tr key={r.key} className="border-b border-neutral-100">
              <td className="py-2 font-mono">{r.key}</td>
              <td className="font-mono">{JSON.stringify(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
