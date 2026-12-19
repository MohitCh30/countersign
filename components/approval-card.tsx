"use client";

import { useEffect, useState } from "react";
import type { CheckoutPayload } from "@/lib/approval/actions";
import { formatINR } from "@/lib/money";

export type Pending = {
  id: string;
  expiresAt: string;
  payloadHash: string;
  payload: CheckoutPayload;
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 text-neutral-700">{label}</span>
      <span className="shrink-0 font-medium tabular-nums">{value}</span>
    </div>
  );
}

export function ApprovalCard({ pending, onDecision }: {
  pending: Pending;
  onDecision: (message: string) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const expires = Date.parse(pending.expiresAt);
  const [expired, setExpired] = useState(() => Date.now() >= expires);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [expires]);

  async function decide(decision: "approve" | "reject") {
    if (busy || expired) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/approvals/${pending.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, payloadHash: pending.payloadHash }),
      });
      const body = await res.json();
      if (res.status === 409 || res.status === 401) {
        onDecision(body.error || "This receipt is no longer available.");
      } else if (!res.ok || (decision === "approve" ? !body.id : !body.ok)) {
        throw new Error();
      } else {
        onDecision(decision === "approve" ? `Simulated order ${body.id} confirmed. No money moved.` : "Checkout rejected.");
      }
    } catch {
      setError("Decision unconfirmed. Check Orders or retry this receipt.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="mx-auto max-w-md border-2 border-neutral-900 bg-white p-4 text-neutral-900 shadow-[4px_4px_0_0_rgba(0,0,0,0.15)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-dashed border-neutral-400 pb-3">
        <h3 className="text-base font-semibold">Review checkout</h3>
        <span className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Simulation</span>
      </div>
      <p className="mt-3 text-sm text-neutral-600">
        These items and prices come from the server. Approving creates a demo order. No money moves.
      </p>
      <ul className="mt-4 space-y-2 text-sm">
        {pending.payload.items.map((it) => (
          <li key={it.offerId}>
            <Row label={`${it.name} ×${it.qty} (${it.merchant})`} value={formatINR(it.unitPriceMinor * it.qty)} />
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1 border-t border-neutral-200 pt-2 text-sm">
        <Row label="Shipping" value={formatINR(pending.payload.shippingMinor)} />
        {pending.payload.discountMinor > 0 && (
          <Row label="Discount" value={`−${formatINR(pending.payload.discountMinor)}`} />
        )}
      </div>
      <div className="my-3 flex flex-wrap items-baseline justify-between gap-1 border-t-2 border-neutral-900 pt-2">
        <span className="text-sm font-medium">Delivered total</span>
        <span className="text-xl font-bold tabular-nums">{formatINR(pending.payload.totalMinor)}</span>
      </div>
      <p className="font-mono text-xs text-neutral-600">{pending.id} · {pending.payloadHash.slice(0, 16)}…</p>
      <p className="mt-1 text-sm font-medium">
        {expired ? "Receipt expired" : <time dateTime={pending.expiresAt}>Expires {new Date(expires).toLocaleTimeString()}</time>}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button disabled={busy || expired} onClick={() => decide("approve")}
          className="min-h-11 grow rounded bg-neutral-900 px-3 text-sm font-semibold text-white disabled:opacity-50">
          Approve demo order
        </button>
        <button disabled={busy || expired} onClick={() => decide("reject")}
          className="min-h-11 rounded border border-neutral-400 px-3 text-sm disabled:opacity-50">
          Reject
        </button>
      </div>
    </article>
  );
}
