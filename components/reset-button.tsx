"use client";

import { useState } from "react";

export function ResetButton() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  async function reset() {
    setState("busy");
    await fetch("/api/session", { method: "POST" });
    setState("done");
    setTimeout(() => setState("idle"), 1500);
  }
  return (
    <button
      onClick={() => void reset()}
      disabled={state === "busy"}
      className="rounded border border-neutral-300 px-3 py-1.5 text-xs disabled:opacity-50"
    >
      {state === "done" ? "Reset done" : state === "busy" ? "Resetting…" : "Reset demo data"}
    </button>
  );
}
