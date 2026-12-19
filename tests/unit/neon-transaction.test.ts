import { expect, it, vi } from "vitest";
import { teamTransaction } from "@/lib/db/client";

const log = vi.hoisted(() => [] as string[]);
vi.mock("@neondatabase/serverless", async (load) => ({
  ...(await load<typeof import("@neondatabase/serverless")>()),
  neon: () => vi.fn(),
  Client: class {
    async connect() { log.push("connect"); }
    async query({ text }: { text: string }) {
      log.push(text.trim().toLowerCase());
      return { rows: [] };
    }
    async end() { log.push("close"); }
  },
}));

it("uses request-scoped Neon transactions and locks before policy reads, including rollback", async () => {
  vi.stubEnv("DATABASE_DRIVER", "neon");
  try {
    await teamTransaction("one", async () => log.push("policy"));
    await expect(teamTransaction("two", async () => { throw new Error("failed write"); })).rejects.toThrow("failed write");
    const begin = expect.stringMatching(/^begin\s+isolation level read committed/);
    const lock = expect.stringContaining("pg_advisory_xact_lock");
    expect(log).toEqual(["connect", begin, lock, "policy", "commit", "close",
      "connect", begin, lock, "rollback", "close"]);
  } finally {
    vi.unstubAllEnvs();
  }
});
