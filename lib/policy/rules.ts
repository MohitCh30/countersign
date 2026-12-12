export type PolicyRule = { key: string; value: unknown };

export type PolicyDecision =
  | { allowed: true }
  | { allowed: false; code: string; reason: string };

export type CartLike = {
  items: {
    offerId: string;
    merchant: string;
    category: string;
    qty: number;
    unitPriceMinor: number;
    lineTotalMinor: number;
  }[];
  totalMinor: number;
};

export type PolicyContext = {
  todaySpendMinor: number;
  recentOrderFingerprints: string[];
};

function read<T>(rules: PolicyRule[], key: string, fallback: T): T {
  const rule = rules.find((r) => r.key === key);
  return rule === undefined ? fallback : (rule.value as T);
}

export const ruleValues = {
  num: (rules: PolicyRule[], key: string, fallback = Number.POSITIVE_INFINITY) =>
    read<number>(rules, key, fallback),
  list: (rules: PolicyRule[], key: string) => read<string[]>(rules, key, []),
  obj: (rules: PolicyRule[], key: string) => read<Record<string, number>>(rules, key, {}),
};
