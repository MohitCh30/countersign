"use client";

import { useEffect, useState } from "react";
import { ApprovalCard, type Pending } from "./approval-card";

export function PendingApprovals({ latest }: { latest?: string }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const res = await fetch("/api/approvals", { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error();
        const rows = await res.json();
        if (!Array.isArray(rows)) throw new Error();
        if (!controller.signal.aborted) {
          setPending(rows);
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 5000);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [latest, refresh]);

  return (
    <section className="space-y-3" aria-label="Checkout decisions">
      {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
      {failed && (
        <p role="alert" className="text-sm text-red-700">
          Could not refresh pending checkouts.{" "}
          <button className="underline" onClick={() => setRefresh((n) => n + 1)}>Retry</button>
        </p>
      )}
      {pending.length > 0 && <h2 className="text-sm font-semibold">Pending approvals ({pending.length})</h2>}
      {pending.map((p) => (
        <ApprovalCard key={p.id} pending={p} onDecision={(message) => {
          setPending((rows) => rows.filter((row) => row.id !== p.id));
          setNotice(message);
          setRefresh((n) => n + 1);
        }} />
      ))}
    </section>
  );
}
