"use client";

import { useState } from "react";

export function ResetButton({ disabled }: { disabled: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  async function reset() {
    setState("busy");
    try {
      const response = await fetch("/api/session", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.reload();
    } catch {
      setState("failed");
    }
  }
  return (
    <button onClick={reset} disabled={disabled || state === "busy"}
      className="min-h-10 shrink-0 rounded border border-neutral-300 px-3 text-xs disabled:opacity-50">
      {state === "failed" ? "Reset failed. Retry" : state === "busy" ? "Resetting…" : "Reset demo data"}
    </button>
  );
}
