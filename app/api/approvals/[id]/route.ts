import { z } from "zod";
import { ApprovalConflict, PolicyBlocked, approveCheckout, rejectCheckout } from "@/lib/shop/orders";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  decision: z.enum(["approve", "reject"]),
  payloadHash: z.string().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getSession(req);
  if (!ctx) return Response.json({ error: "Session expired." }, { status: 401 });
  const { id } = await params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });

  try {
    if (parsed.data.decision === "reject") {
      await rejectCheckout(id, ctx);
      return Response.json({ ok: true });
    }
    if (!parsed.data.payloadHash) {
      return Response.json({ error: "payloadHash required" }, { status: 400 });
    }
    const order = await approveCheckout(id, ctx, parsed.data.payloadHash);
    return Response.json(order);
  } catch (e) {
    if (e instanceof PolicyBlocked || e instanceof ApprovalConflict) {
      return Response.json({ error: e.message }, { status: 409 });
    }
    return Response.json({ error: "Decision could not be confirmed. Check Orders or retry." }, { status: 500 });
  }
}
