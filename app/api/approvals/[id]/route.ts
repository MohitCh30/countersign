import { z } from "zod";
import { approveCheckout, rejectCheckout } from "@/lib/shop/orders";
import { getOrCreateSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  decision: z.enum(["approve", "reject"]),
  payloadHash: z.string().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await getOrCreateSession(req);
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });

  if (parsed.data.decision === "reject") {
    await rejectCheckout(id, ctx.userId);
    return Response.json({ ok: true });
  }
  if (!parsed.data.payloadHash) {
    return Response.json({ error: "payloadHash required" }, { status: 400 });
  }
  try {
    const order = await approveCheckout(id, ctx.userId, parsed.data.payloadHash);
    return Response.json(order);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}
