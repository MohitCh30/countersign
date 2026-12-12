export const LIMITS = {
  maxTurns: 12,
  maxToolCallsPerTurn: 8,
  maxCodeCalls: 8,
  maxCodeStatements: 1000,
  codeTimeoutMs: 3000,
  tokenBudget: 60_000,
} as const;
