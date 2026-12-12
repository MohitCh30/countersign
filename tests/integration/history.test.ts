import { describe, expect, it } from "vitest";
import { appendMessage, historyTranscript } from "@/lib/chat/history";

describe("chat history", () => {
  it("keeps order and ignores empty messages", async () => {
    const sid = `sess_test_${Date.now()}`;
    await appendMessage(sid, "user", "find a keyboard");
    await appendMessage(sid, "assistant", "here are two");
    await appendMessage(sid, "user", "   ");
    expect(await historyTranscript(sid)).toBe("user: find a keyboard\nassistant: here are two");
  });

  it("returns empty for an unknown session", async () => {
    expect(await historyTranscript("sess_none")).toBe("");
  });
});
