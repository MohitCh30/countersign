import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray, lte } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, teamTransaction } from "../db/client";
import { mcpTokens } from "../db/schema";
import type { Owner } from "../session";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export const MAX_ACTIVE_TOKENS = 5;

export async function mintMcpToken({ teamId, userId }: Owner) {
  return teamTransaction(teamId, async (db) => {
    const now = new Date();
    await db.delete(mcpTokens).where(lte(mcpTokens.expiresAt, now));
    const older = await db.select({ id: mcpTokens.id }).from(mcpTokens)
      .where(eq(mcpTokens.teamId, teamId))
      .orderBy(desc(mcpTokens.createdAt))
      .offset(MAX_ACTIVE_TOKENS - 1);
    if (older.length) {
      await db.delete(mcpTokens).where(inArray(mcpTokens.id, older.map((row) => row.id)));
    }
    const token = `mcp_${nanoid(40)}`;
    const expiresAt = new Date(now.getTime() + 24 * 3600_000);
    await db.insert(mcpTokens).values({
      id: `mt_${nanoid(10)}`, teamId, userId, tokenHash: hashToken(token), expiresAt,
    });
    return { token, expiresAt };
  });
}

export async function ownerForMcpToken(token: string): Promise<Owner | null> {
  if (!token.startsWith("mcp_")) return null;
  const [row] = await getDb()
    .select({ teamId: mcpTokens.teamId, userId: mcpTokens.userId })
    .from(mcpTokens)
    .where(and(eq(mcpTokens.tokenHash, hashToken(token)), gt(mcpTokens.expiresAt, new Date())))
    .limit(1);
  return row?.userId ? { teamId: row.teamId, userId: row.userId } : null;
}
