<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Repo hygiene and secrets (hard rules)

- Never commit build output or local state: `.open-next/`, `.wrangler/`, `.next/`, `.dev.vars`, `test-results/`, `playwright-report/`. Generated bundles can inline real env values.
- Before any `git add -A`, run `git status` and check what will be staged. Never stage generated directories.
- Never read, print, echo, or paste `.env*` values, connection strings, or API keys into chat or logs. Pass them only by piping into the tool that needs them.
- If a secret is ever committed, treat it as leaked: rotate it and rewrite history before pushing.
