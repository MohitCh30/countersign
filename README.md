# Countersign

Countersign is a shopping agent with a simulated store. Ask it to compare offers, prepare a cart and request checkout. **Only the browser owner can approve the receipt. No money moves.**

[Hosted demo](https://countersign.mohitchdev.me) · [Demo walkthrough](docs/demo-script.md) · [Engineering notes](docs/qa/exploratory-log.md)

The hosted version may differ from this branch. Countersign started as a Nebula9 Full Stack GenAI internship assignment.

## Try three decisions

1. Ask “Compare the two RK84 offers, cheapest delivered first.” Then ask “Buy the second one.” Check the merchant, shipping and total on the receipt before approving.
2. Ask for six LED desk lamps. The quantity limit is five per merchant offer. Splitting the quantity across lines still counts as six. Check the blocked decision in Audit.
3. Open Connect in a fresh browser, create a personal token and connect an MCP client. Prepare a checkout, then reject it in that browser. The client has no approval tool.

## How the system works

- **Conversation.** A Next.js route streams events from an OpenAI Agents SDK runner to React. The planner returns a validated plan. The runner can continue if planning fails. The last 12 messages, bounded to 6,000 characters, include recent offer IDs and delivered prices for follow-ups.
- **Shop.** The agent, restricted JavaScript interpreter and seven MCP tools share argument validation and the shop implementation. Code mode uses an allowlisted syntax tree. Direct and nested calls share duplicate checks and per-tool limits. The runner allows ten turns.
- **Pricing.** The server looks up offers, combines repeated offer IDs and charges shipping once per offer. Search limits use rupees and include delivery for one unit. Stored money uses integer paise. The app checks recognised overall chat budgets against the cart after shipping and discounts. A human should still check the wording and final amount.
- **Consent.** The browser renders the server's stored receipt. The hash covers items, amounts, user and expiry. Approval checks the session owner, team, receipt, hash and ten-minute expiry. An exact retry returns the existing order. A stale or unrelated decision fails.
- **Transactions.** The server takes a transaction-scoped PostgreSQL advisory lock per team before checking spend and recent duplicates. Under read committed isolation, a waiting request sees the prior commit on its next query. The claim, order, items, final status and success audit commit together. An unexpected error rolls those writes back. A policy refusal commits the rejected state and reason. Daily spend resets at midnight UTC.
- **Storage.** Local requests use the PostgreSQL pool. Cloudflare Workers use Neon HTTP for simple queries and a request-scoped Neon WebSocket client for interactive transactions. Each transaction closes that connection. This preserves one policy engine at the cost of a connection for transactional work.
- **Observability.** Traces distinguish planner and agent-loop usage, shop calls, code and checkout decisions. Run totals include the planner when available. Missing usage is unknown. Human decisions link the receipt and order to the originating chat run. MCP actions appear in Audit. Agent telemetry is best-effort. Audit records are append-only by application convention.

## Local setup

Use Node.js 22.12 or newer in the 22.x line and PostgreSQL. Copy the environment template locally and configure the database, session secret, OpenAI-compatible chat endpoint, model, key, demo token and application URL. Use a dedicated development database.

```sh
npm ci --legacy-peer-deps
cp .env.example .env
docker compose up -d postgres
npm run db:migrate
npm run db:seed
npm run dev
```

The install flag preserves this lockfile's Node 20 type definitions despite Vitest's newer optional peer requirement. The Compose service exposes PostgreSQL on port 5435. Set `DATABASE_DRIVER` to `pg` locally or `neon` for Neon. Open [the console](http://localhost:3000) for a local server. Live chat needs a working compatible provider. The seeded catalogue and scripted checks can run without a provider account.

**Upgrade.** Apply migration `0004_approval_ownership_and_usage` before running this revision. It adds token ownership and run links and permits missing usage. Older personal tokens lack an owner and must be replaced from Connect. Existing orders are preserved. For rollback, revert the application first and retain the additive columns. Re-mint personal tokens after switching versions.

## MCP

Connect issues a 24-hour token scoped to the current user and team. Only a hash is stored. The five newest active tokens per team are kept. Use the instructions on Connect without sharing or recording the token. The shared demo credential can explore the catalogue and cart. Checkout requires a personal token.

For a local demo, set `COUNTERSIGN_MCP_TOKEN` using Connect and make sure `APP_BASE_URL` points to that same instance. Run `node --import tsx scripts/mcp-demo.ts`. The script prepares one receipt and checks a quantity refusal. Open the console in the original browser to decide.

## Verification

The [CI workflow](.github/workflows/ci.yml) uses an isolated PostgreSQL service. It migrates and seeds the database, runs lint and type checks, executes unit and integration tests and scripted scenarios, builds the app, then runs Chromium against the production server.

- `npm run lint` and `npm run typecheck` check the source.
- `npm test -- tests/unit` runs without PostgreSQL. `npm test` also runs integration tests. Set `TEST_DATABASE_URL` for a dedicated, migrated test database or use the local `countersign_test` database on port 5435. To migrate the test database with the same settings as the tests, run `node --import tsx --import ./tests/setup.ts lib/db/migrate.ts`.
- `npm run evals` exercises four scripted behaviours using the configured database. Use a disposable database for evaluations.
- `npm run build` creates the production build. With the server running locally, install Chromium with `npx playwright install chromium` and run `npm run test:e2e`. The default browser suite checks mobile layout and MCP decisions. Set `LIVE_MODEL=1` to include the two provider-backed browser cases.

### Live evaluation

Run `npm run evals:live` only with a configured provider and a freshly migrated evaluation database. The [20 tasks](evals/tasks.ts) cover lookup, purchases, policy refusals and clarifications, including multi-turn and Hindi requests. Each runs three times in a fresh session. The command prints JSON lines with the model, prompt revision, task outcomes, run IDs, usage and timing. It returns a failing status for missed cases and stops after three consecutive incomplete trials.

The grader checks tools, receipts and orders. It uses a question mark as a simple clarification signal. Review ambiguous outcomes by run ID. Median and p95 cover the entire task, including setup turns. Tokens per success includes failed attempts and is omitted as a numeric measure when usage is missing. The runner does not infer a currency cost from token counts. Scripted passes and offline provider fixtures are not live-model scores.

## Limits and design history

The store contains 12 seeded products. There is no real merchant or payment provider. Session cookies identify demo visitors. Reset removes the team's carts, pending actions, simulated orders, personal tokens and chat history while retaining audit records and traces. Rate limiting is per Worker instance. Avoid entering personal information.

I kept a single agent and one Next.js deployment so the policy and approval logic could stay together. The external MCP endpoint delegates to the same shop code as the in-process agent.

AI coding tools helped with scaffolding, tests and review. The initial configuration enabled caching and partial prefetching that caused cross-request failures on Workers. I disabled those options and selected the Workers-compatible SDK shims. The [QA log](docs/qa/exploratory-log.md) records the original symptoms.
