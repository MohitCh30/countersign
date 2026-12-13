# Countersign

An agentic shopping assistant you can actually hand a card to. The agent searches a
catalog, compares merchant offers, builds a cart and prepares a checkout - but it
**cannot pay**. Every checkout becomes a pending action that a human must approve, and the
approval card is rendered by the server from the real pending payload, bound to its hash.
What you approve is exactly what executes.

Built for the Nebula9 Full Stack GenAI Intern build assignment.

Live: https://countersign.mohitchdev.me

## What it demonstrates

- **Agent loop** with model-decided tool calls (OpenAI Agents SDK, `Runner` with a turn limit).
- **Tool calling** over a typed Shop SDK with Zod validation, plus a **code-mode** tool
  (`run_code`) that executes a capability-scoped JS subset.
- **MCP**: `/api/mcp` is a real MCP server (streamable HTTP, bearer token) exposing the Shop tools.
- **Structured outputs**: the planner schema is Zod-validated.
- **Observability**: every run and span (LLM step, tool, code, policy, approval) is stored and
  viewable at `/traces`.
- **Guardrails**: the model cannot pay, product text is treated as data, cart prices are
  server-owned, duplicate tool calls are blocked, and every run is capped.
- **Human-in-the-loop**: hash-bound, single-use, expiring approval.
- **Streaming UI**: SSE timeline with a stop button, loading, error and retry states.

## Architecture

Browser (Next.js app, React 19)
→ `/api/chat` (SSE) → agent runner (OpenAI Agents SDK)
→ Shop SDK tools (search, offers, reviews, cart, coupon, checkout)
→ policy engine → pending action → human approval → order
→ Postgres (Neon) for state, audit and traces.

The trust boundary is the point: the model is untrusted input. Tool arguments are
validated, prices come from the database, policy is evaluated server-side, and approval is
claimed atomically with a hash over the payload plus user and expiry. The order carries a
unique idempotency key, so double clicks cannot charge twice.

## Stack

Next.js 16 (App Router), TypeScript, Tailwind 4, OpenAI Agents SDK, Zod, Drizzle ORM,
Neon Postgres, `@modelcontextprotocol/sdk`, acorn, Vitest, Playwright. Deployed on
Cloudflare Workers via OpenNext.

## Setup

```bash
npm install
cp .env.example .env   # fill in real values
docker compose up -d postgres
npm run db:migrate && npm run db:seed
npm run dev
```

Env: `DATABASE_URL`, `DATABASE_DRIVER` (`pg` locally, `neon` on Workers), `SESSION_SECRET`,
`LLM_API_BASE`, `LLM_MODEL`, `LLM_API_KEY`, `MCP_DEMO_TOKEN`,
`APP_BASE_URL`.

Checks: `npm test`, `npm run lint`, `npm run typecheck`, `npm run evals`, `npm run test:e2e`.

## Key decisions and trade-offs

- **OpenAI Agents SDK over LangGraph.** The SDK is production-proven in my day job, and
  LangGraph's graph abstraction made a simple agent loop harder to debug (it looped).
- **Next.js + TypeScript, one deploy target.** The brief requires Next.js for the frontend;
  keeping the backend in route handlers removed a second service and its networking.
- **Seeded catalog behind a provider interface, no real payments.** The demo must work
  without keys and must never move real money; the merchant is simulated.
- **Capability-scoped AST interpreter for code mode, not `vm`.** Cloudflare Workers has no
  `vm`. Parsing with acorn and evaluating only an allowlisted AST is portable, and every SDK
  call still passes policy. Alternative: a plain JSON plan executor (less expressive).
- **Consent integrity.** Approval dialogs are normally narrated by the agent, which is
  forgeable (see "What You Approve Is What Executes", 2026). Here the card is rendered from
  the server payload and the approval is bound to its hash.
- **MCP exposed, not self-called.** The agent calls the SDK in process; `/api/mcp` serves
  external clients. Avoids a self-referential request hop on Workers.

## Known limitations

- Simulated merchant and payments; no real money moves.
- The code-mode interpreter is a capability layer, not a general runtime; only an allowlisted
  JS subset runs.
- Rate limiting is per session, in memory, per Worker instance; it is not a distributed limiter. The audit trail is append-only by application convention, not enforced by database grants or triggers.
- Single agent; no multi-agent orchestration.
- External MCP clients share one demo team, guarded by the bearer token.
- Prompt is kept in the repo for the submission; in production it would live in a prompt
  registry so it can change without a deploy.

## How AI tools were used

I used AI coding tools throughout (agentic coding assistant for scaffolding, tests and
review). One concrete example of AI-generated code I had to fix: the scaffolded Next.js
config enabled `cacheComponents` and `partialPrefetching` by default, which on Cloudflare
Workers triggered a known OpenNext cross-request promise bug ("This promise was created by
a request that has since ended") and made every page return 500. I disabled both, and
separately had to alias the Agents SDK's workerd shims because the server build resolved the
Node shims, whose `AsyncLocalStorage.enterWith()` is not implemented on Workers.
