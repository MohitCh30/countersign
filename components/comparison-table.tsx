import { formatINR } from "@/lib/money";

export type OfferUI = {
  id: string;
  merchant: string;
  priceMinor: number;
  shippingMinor: number;
  inStock: boolean;
};

export function ComparisonTable({ offers }: { offers: OfferUI[] }) {
  if (offers.length === 0) return <p className="text-sm text-neutral-500">No offers.</p>;
  const best = Math.min(...offers.filter((o) => o.inStock).map((o) => o.priceMinor + o.shippingMinor));
  return (
    <table className="w-full text-left text-sm">
      <thead className="border-b border-neutral-200 text-xs uppercase text-neutral-500">
        <tr>
          <th className="py-1">Merchant</th>
          <th>Price</th>
          <th>Shipping</th>
          <th>Total</th>
          <th>Stock</th>
        </tr>
      </thead>
      <tbody>
        {offers.map((o) => {
          const total = o.priceMinor + o.shippingMinor;
          return (
            <tr key={o.id} className={`border-b border-neutral-100 ${total === best ? "font-medium" : ""}`}>
              <td className="py-1">{o.merchant}</td>
              <td>{formatINR(o.priceMinor)}</td>
              <td>{formatINR(o.shippingMinor)}</td>
              <td>
                {formatINR(total)}
                {total === best ? <span className="ml-1 text-xs text-emerald-700">best</span> : null}
              </td>
              <td>{o.inStock ? "in stock" : "out"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
