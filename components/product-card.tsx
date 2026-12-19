import { formatINR } from "@/lib/money";

export type ProductSummaryUI = {
  id: string;
  name: string;
  category: string;
  minPriceMinor: number;
  merchantCount: number;
};

export function ProductCards({ items }: { items: ProductSummaryUI[] }) {
  if (items.length === 0) return <p className="text-sm text-neutral-500">No products matched.</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {items.map((p) => (
        <article key={p.id} className="rounded-lg border border-neutral-200 p-3">
          <h3 className="text-sm font-medium">{p.name}</h3>
          <p className="text-xs text-neutral-500">{p.category}</p>
          <p className="mt-1 text-sm font-semibold">Delivered from {formatINR(p.minPriceMinor)}</p>
          <p className="text-xs text-neutral-500">
            {p.merchantCount} merchant{p.merchantCount === 1 ? "" : "s"}
          </p>
        </article>
      ))}
    </div>
  );
}
