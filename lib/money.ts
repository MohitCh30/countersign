const MAX_RUPEES = 1_000_000_000;
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export function toMinor(input: string | number): number {
  const raw = typeof input === "number" ? (Number.isFinite(input) ? String(input) : "") : input;
  const cleaned = raw.replace(/[₹,\s]/g, "");
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) throw new Error(`invalid money: ${String(input)}`);
  const rupees = Number(m[1]);
  if (rupees > MAX_RUPEES) throw new Error("money out of range");
  const paise = Number((m[2] ?? "").padEnd(2, "0"));
  return rupees * 100 + paise;
}

export function formatINR(minor: number): string {
  if (!Number.isInteger(minor)) throw new Error("minor units must be an integer");
  return inr.format(minor / 100);
}
