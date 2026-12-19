import { getOrders } from "@/lib/shop/orders";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await getSession(req);
  if (!ctx) return Response.json([]);
  return Response.json(await getOrders(ctx.teamId));
}
