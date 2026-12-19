# Countersign reliability checks

This record covers the local branch on 19 December 2026. The checked-in [workflow](../../.github/workflows/ci.yml) defines the normal hosted checks. The local run had no socket access.

## Results

| Check | Result | Evidence and limits |
| --- | --- | --- |
| Branch export | Passed | All changed source files matched an export of the staged Git tree. The original résumé stayed outside the repository. |
| Dependency install | Passed with an adjustment | npm installed 736 locked packages from cache with legacy peer resolution and install scripts disabled. The sandbox blocked esbuild’s install-time subprocess. CI leaves install scripts enabled. |
| Migrations | Passed | The existing schema upgraded. A fresh PostgreSQL 18.6 database also accepted the migrator twice, with exactly five migration records and 12 seeded products. |
| Lint and types | Passed | ESLint and TypeScript completed on the exported source. |
| Vitest | Passed | 100 tests across 25 files. A temporary test adapter ran generated SQL through PostgreSQL in single-user mode, with an actual transaction per checked-out client. SQL operations were serialised. |
| Scripted scenarios | Passed | All four deterministic cases passed. |
| Production build | Passed with an adjustment | Next.js generated all 10 static pages. The temporary checkout ran the installed Tailwind loader separately and used the TypeScript compiler API. Default Turbopack could not open its loader port. The branch keeps the normal build settings. |
| Compiled routes | Passed in process | The built handlers completed personal token creation, cart, policy refusal, reject, approve, retry, order and audit checks, streaming chat with mock provider usage, then reset. No network server was used. |
| Browser layout | Passed with simulated data | The six pages fit 320, 390 and 1280 CSS pixels. All six navigation links fit at each width. React components ran with compiled CSS and fixture HTTP responses. |
| Browser decisions | Passed with simulated data | One receipt was visible. A simulated disconnect left it available to retry. Pressing Enter confirmed one simulated order. A separate rejection cleared the receipt. |
| Live evaluation harness | Passed with simulated data | An always-clarify fixture completed all 60 trials. The scorer accepted 12 clarification cases, rejected 48 other cases and returned failure as intended. A separate simulated provider test exercised a valid purchase and planner plus agent usage. |
| Live model | Blocked | NVIDIA DNS resolution failed. The live runner stopped after three incomplete trials. No model quality or latency score was obtained. |
| Playwright and CI | Blocked locally | Playwright discovered six cases. The web server could not listen on port 3000. GitHub Actions was not run. |

## What the regression tests protect

- [Personal MCP tokens](../../tests/integration/mcp-token.test.ts) cover the full decision route. A receipt can be visible to the owner and still fail to approve, so the test checks the stored order and the visitor boundary.
- [Checkout](../../tests/integration/checkout.test.ts) covers repeated offer IDs, one shipping charge, the five-unit boundary, combined spend and competing receipts. The two seeded totals of ₹4,499 and ₹1,548 cannot both fit a ₹5,000 test budget.
- [Approval](../../tests/integration/approval.test.ts) forces the order-line insert to fail. The order and success audit must be absent, and the original receipt must remain pending. Replaying a valid receipt returns the same order.
- [History](../../tests/integration/history.test.ts) inspects the next model input for the previous offer IDs, order and current question. It checks a second session and reset.
- [Runner](../../tests/integration/runner.test.ts) exercises the same approval event and duplicate checks through code mode. [Browser cases](../../tests/e2e/receipts.spec.ts) cover responsive navigation and recovery.

## Remaining integration checks

Run the workflow on a regular PostgreSQL server to verify overlapping connections and the default build. The Neon test substitutes the socket client to verify lock ordering, rollback and cleanup. The deployed Workers and Neon connection still need a staging check. A provider-backed run is required for any claim about real model quality.
