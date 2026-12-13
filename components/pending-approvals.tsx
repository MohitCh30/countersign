"use client";

import { useEffect, useState } from "react";
import { ApprovalCard } from "./approval-card";

type Pending = { id: string };

export function PendingApprovals() {
  const [pending, setPending] = useState<Pending[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch("/api/approvals")
        .then((r) => r.json())
        .then((rows: Pending[]) => {
          if (!cancelled) setPending(rows);
        })
        .catch(() => {});
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (pending.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500">
        Pending approvals ({pending.length})
      </h2>
      {pending.map((p) => (
        <ApprovalCard key={p.id} pendingActionId={p.id} />
      ))}
    </section>
  );
}
