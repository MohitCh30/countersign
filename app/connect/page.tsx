"use client";

import { useState } from "react";

type Minted = { token: string; url: string; expiresAt: string };

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="rounded border border-neutral-300 px-2 py-0.5 text-xs"
    >
      {done ? "copied" : "copy"}
    </button>
  );
}

function Block({ title, code }: { title: string; code: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{title}</h3>
        <Copy text={code} />
      </div>
      <pre className="overflow-auto rounded bg-neutral-100 p-3 text-xs text-neutral-900">{code}</pre>
    </div>
  );
}

export default function ConnectPage() {
  const [data, setData] = useState<Minted | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function mint() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/mcp/token", { method: "POST" });
      if (!res.ok) throw new Error();
      setData(await res.json());
    } catch {
      setError("Could not create a token. Wait a moment and try again.");
    } finally {
      setBusy(false);
    }
  }

  const cli = data
    ? `export COUNTERSIGN_MCP_TOKEN=${data.token}\ncodex mcp add countersign --url ${data.url} --bearer-token-env-var COUNTERSIGN_MCP_TOKEN`
    : "";
  const toml = data
    ? `[mcp_servers.countersign]\nurl = "${data.url}"\nbearer_token_env_var = "COUNTERSIGN_MCP_TOKEN"`
    : "";

  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">Connect an MCP client</h1>
      <p className="text-sm text-neutral-600">
        Mint a 24-hour token for this session&apos;s team, then paste the snippet into Codex, Claude
        Code, Cursor or any MCP client. Return to the console in this browser to approve or reject a simulated checkout.
      </p>
      <button
        onClick={() => void mint()}
        disabled={busy}
        className="min-h-11 rounded bg-neutral-900 px-3 text-sm font-medium text-white disabled:opacity-50"
      >
        {busy ? "Minting…" : data ? "Mint another token" : "Generate MCP token"}
      </button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {data ? (
        <div className="space-y-4">
          <p className="text-xs text-neutral-500">
            Expires {new Date(data.expiresAt).toISOString().slice(0, 16).replace("T", " ")} UTC. The
            token is shown once. Treat it like a password.
          </p>
          <Block title="Codex CLI" code={cli} />
          <Block title="config.toml" code={toml} />
          <Block
            title="Claude Code"
            code={`claude mcp add --transport http countersign ${data.url} --header "Authorization: Bearer ${data.token}"`}
          />
        </div>
      ) : null}
    </section>
  );
}
