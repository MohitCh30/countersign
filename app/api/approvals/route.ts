import { listPending } from "@/lib/shop/orders";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { ctx } = await getOrCreateSession(req);
  const rows = await listPending(ctx.teamId);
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
