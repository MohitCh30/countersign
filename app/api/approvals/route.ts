import { listPending } from "@/lib/shop/orders";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await getSession(req);
  if (!ctx) return Response.json([]);
  const rows = await listPending(ctx);
  return Response.json(
    rows.map((r) => ({
      id: r.id,
      totalMinor: (r.payloadJson as { totalMinor: number }).totalMinor,
      expiresAt: r.expiresAt,
      payloadHash: r.payloadHash,
      payload: r.payloadJson,
    })),
  );
}
