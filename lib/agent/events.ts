import type { PolicyCheck } from "../policy/engine";

export type AgentEvent =
  | { type: "run"; runId: string }
  | { type: "plan"; goal: string; constraints: string[]; nextAction: string; rationale: string }
  | { type: "turn"; turn: number }
  | { type: "text"; text: string }
  | { type: "tool"; name: string; args: unknown; result?: unknown; status: "called" | "ok" | "error" }
  | { type: "code"; source: string; calls: number; status: "ok" | "error" }
  | { type: "policy"; code: string; reason: string; checks?: PolicyCheck[] }
  | { type: "approval"; pendingActionId: string; totalMinor: number; expiresAt: string }
  | { type: "done"; final: string }
  | { type: "error"; message: string };
