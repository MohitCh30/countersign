"use client";

import { useEffect, useState } from "react";
import { formatINR } from "@/lib/money";

type Pending = {
  id: string;
  totalMinor: number;
  expiresAt: string;
  payloadHash: string;
  payload: {
    items: { name: string; merchant: string; qty: number; unitPriceMinor: number }[];
    shippingMinor: number;
    discountMinor: number;
    totalMinor: number;
  };
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-neutral-500">{label}</span>
      <span className="flex-1 border-b border-dotted border-neutral-300" />
      <span>{value}</span>
    </div>
  );
}

export function ApprovalCard({ pendingActionId }: { pendingActionId: string }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/approvals")
      .then((r) => r.json())
      .then((rows: Pending[]) => setPending(rows.find((r) => r.id === pendingActionId) ?? null))
      .catch(() => setPending(null));
  }, [pendingActionId]);

  async function decide(decision: "approve" | "reject") {
    if (!pending) return;
    setBusy(true);
    const res = await fetch(`/api/approvals/${pending.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision, payloadHash: pending.payloadHash }),
    });
    const body = await res.json();
    setResult(
      res.ok
        ? decision === "approve"
          ? `Paid. Order ${body.id}.`
          : "Rejected."
        : `Refused: ${body.error}`,
    );
    setBusy(false);
  }

  if (!pending) return <p className="text-xs text-neutral-500">Waiting for the approval details…</p>;

  return (
    <div className="mx-auto max-w-md border-2 border-neutral-900 bg-white p-5 font-mono text-neutral-900 shadow-[4px_4px_0_0_rgba(0,0,0,0.15)]">
      <div className="flex items-baseline justify-between border-b-2 border-dashed border-neutral-300 pb-2">
        <h3 className="text-sm font-bold uppercase tracking-widest">Countersign</h3>
        <span className="text-xs uppercase">approval required</span>
      </div>
      <p className="mt-2 text-[11px] leading-snug text-neutral-500">
        Rendered by the server from the pending action. Approving executes exactly this
        payload, not the model&apos;s description of it.
      </p>
      <ul className="mt-3 space-y-1 text-sm">
        {pending.payload.items.map((it, i) => (
          <li key={i}>
            <Row
              label={`${it.name} ×${it.qty} (${it.merchant})`}
              value={formatINR(it.unitPriceMinor * it.qty)}
            />
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1 border-t border-neutral-200 pt-2 text-sm">
        <Row label="Shipping" value={formatINR(pending.payload.shippingMinor)} />
        {pending.payload.discountMinor > 0 ? (
          <Row label="Discount" value={`-${formatINR(pending.payload.discountMinor)}`} />
        ) : null}
      </div>
      <div className="mt-2 flex items-baseline justify-between border-t-2 border-neutral-900 pt-2">
        <span className="text-xs uppercase tracking-widest">Total</span>
        <span className="text-xl font-bold">{formatINR(pending.payload.totalMinor)}</span>
      </div>
      <p className="mt-2 truncate text-[10px] text-neutral-400">
        action {pending.id} · hash {pending.payloadHash.slice(0, 16)}… · expires{" "}
        {new Date(pending.expiresAt).toISOString().slice(11, 16)} UTC
      </p>
      {result ? (
        <p className="mt-3 text-sm font-bold">{result}</p>
      ) : (
        <div className="mt-4 flex gap-2">
          <button
            disabled={busy}
            onClick={() => decide("approve")}
            className="flex-1 bg-neutral-900 px-3 py-2 text-sm font-bold uppercase tracking-wide text-white disabled:opacity-50"
          >
            Sign and pay
          </button>
          <button
            disabled={busy}
            onClick={() => decide("reject")}
            className="border-2 border-neutral-900 px-3 py-2 text-sm uppercase tracking-wide disabled:opacity-50"
          >
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
