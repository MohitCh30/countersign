import { and, eq, gt, inArray } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { nanoid } from "nanoid";
import { getConfig } from "./config";
import { getDb } from "./db/client";
import { seedTeamDefaults } from "./db/seed";
import { cartItems, carts, mcpTokens, messages, orderItems, orders, pendingActions, sessions, teams, users } from "./db/schema";

export type SessionCtx = { userId: string; teamId: string; sessionId: string };

const COOKIE = "cs_session";
const MAX_AGE_SECONDS = 7 * 24 * 3600;
const key = (secret: string) => new TextEncoder().encode(secret);

export async function signSession(ctx: SessionCtx, secret: string): Promise<string> {
  return new SignJWT({ tid: ctx.teamId, sid: ctx.sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(ctx.userId)
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(key(secret));
}

export async function verifySession(
  token: string,
  secret: string,
): Promise<SessionCtx | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret));
    if (!payload.sub || typeof payload.tid !== "string" || typeof payload.sid !== "string") {
      return null;
    }
    return { userId: payload.sub, teamId: payload.tid, sessionId: payload.sid };
  } catch {
    return null;
  }
}

function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return undefined;
}

function cookieHeader(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}${secure}`;
}

export async function getOrCreateSession(
  req: Request,
): Promise<{ ctx: SessionCtx; setCookie?: string }> {
  const { sessionSecret } = getConfig();
  const db = getDb();

  const raw = readCookie(req.headers.get("cookie"), COOKIE);
  if (raw) {
    const ctx = await verifySession(raw, sessionSecret);
    if (ctx) {
      const rows = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.id, ctx.sessionId), gt(sessions.expiresAt, new Date())))
        .limit(1);
      if (rows.length === 1) return { ctx };
    }
  }

  const teamId = `team_${nanoid(10)}`;
  const userId = `user_${nanoid(10)}`;
  const sessionId = `sess_${nanoid(10)}`;
  const expiresAt = new Date(Date.now() + MAX_AGE_SECONDS * 1000);

  await db.insert(teams).values({ id: teamId, name: "Visitor demo team" });
  await db.insert(users).values({ id: userId, teamId });
  await db.insert(sessions).values({ id: sessionId, userId, teamId, expiresAt });
  await seedTeamDefaults(db, teamId);

  const ctx = { userId, teamId, sessionId };
  return { ctx, setCookie: cookieHeader(await signSession(ctx, sessionSecret)) };
}

export async function resetSession(teamId: string, sessionId?: string): Promise<void> {
  const db = getDb();
  const teamOrders = await db.select({ id: orders.id }).from(orders).where(eq(orders.teamId, teamId));
  if (teamOrders.length > 0) {
    await db.delete(orderItems).where(inArray(orderItems.orderId, teamOrders.map((o) => o.id)));
  }
  const teamCarts = await db.select({ id: carts.id }).from(carts).where(eq(carts.teamId, teamId));
  if (teamCarts.length > 0) {
    await db.delete(cartItems).where(inArray(cartItems.cartId, teamCarts.map((c) => c.id)));
  }
  await db.delete(pendingActions).where(eq(pendingActions.teamId, teamId));
  await db.delete(orders).where(eq(orders.teamId, teamId));
  await db.delete(carts).where(eq(carts.teamId, teamId));
  await db.delete(mcpTokens).where(eq(mcpTokens.teamId, teamId));
  if (sessionId) await db.delete(messages).where(eq(messages.sessionId, sessionId));
}
