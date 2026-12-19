"use client";

import { formatINR } from "@/lib/money";
import { useJson } from "@/lib/client/use-json";

type Order = { id: string; status: string; totalMinor: number; createdAt: string };

export default function OrdersPage() {
  const { data, error, loading } = useJson<Order[]>("/api/orders");
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Orders</h1>
      <p className="text-sm text-neutral-600">All orders are simulated. No money moved.</p>
      {loading ? <p className="text-sm text-neutral-500">Loading…</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {data && data.length === 0 ? <p className="text-sm text-neutral-500">No orders yet.</p> : null}
      <ul className="space-y-2">
        {(data ?? []).map((o) => (
          <li key={o.id} className="flex flex-wrap justify-between gap-2 rounded border border-neutral-200 p-3 text-sm">
            <span className="font-mono">{o.id}</span>
            <span>{o.status}</span>
            <span>{new Date(o.createdAt).toISOString().slice(0, 16).replace("T", " ")} UTC</span>
            <span className="font-medium">{formatINR(o.totalMinor)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
