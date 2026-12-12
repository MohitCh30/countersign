import { createHash } from "node:crypto";
import { and, desc, eq, gt, lt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "../db/client";
import { mcpTokens } from "../db/schema";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export const MAX_ACTIVE_TOKENS = 5;

export async function mintMcpToken(teamId: string): Promise<{ token: string; expiresAt: Date }> {
  const db = getDb();
  await db.delete(mcpTokens).where(lt(mcpTokens.expiresAt, new Date()));
  const active = await db
    .select({ id: mcpTokens.id })
    .from(mcpTokens)
    .where(and(eq(mcpTokens.teamId, teamId), gt(mcpTokens.expiresAt, new Date())))
    .orderBy(desc(mcpTokens.createdAt));
  for (const row of active.slice(MAX_ACTIVE_TOKENS - 1)) {
    await db.delete(mcpTokens).where(eq(mcpTokens.id, row.id));
  }
  const token = `mcp_${nanoid(40)}`;
  const expiresAt = new Date(Date.now() + 24 * 3600_000);
  await db
    .insert(mcpTokens)
    .values({ id: `mt_${nanoid(10)}`, teamId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function teamForMcpToken(token: string): Promise<string | null> {
  if (!token.startsWith("mcp_")) return null;
  const [row] = await getDb()
    .select()
    .from(mcpTokens)
    .where(and(eq(mcpTokens.tokenHash, hashToken(token)), gt(mcpTokens.expiresAt, new Date())))
    .limit(1);
  return row?.teamId ?? null;
}
