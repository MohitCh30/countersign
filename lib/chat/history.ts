import { desc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { messages } from "../db/schema";

export async function appendMessage(
  sessionId: string,
  role: "user" | "assistant",
  content: string,
): Promise<void> {
  if (!content.trim()) return;
  await getDb().insert(messages).values({ sessionId, role, content: content.slice(0, 4000) });
}

export async function historyTranscript(sessionId: string, limit = 12): Promise<string> {
  const rows = await getDb()
    .select()
    .from(messages)
    .where(eq(messages.sessionId, sessionId))
    .orderBy(desc(messages.id))
    .limit(limit);
  if (rows.length === 0) return "";
  return rows
    .reverse()
    .map((m) => `${m.role}: ${m.content}`)
    .join("\n")
    .slice(0, 6000);
}
