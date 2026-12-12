# Exploratory QA log - agent-browser against the live deployment

Tool: agent-browser 0.34.0 (session `csqa`), target https://countersign.mohitchdev.me

## 2026-12-11

1. **Agent run crashed on Workers: `asyncLocalStorage.enterAsync() is not implemented`.**
   The Next/Turbopack server build resolved the Agents SDK's Node shims, whose
   `AsyncLocalStorage.enterWith()` does not exist on workerd. Fixed by aliasing
   `@openai/agents-core/_shims` to the SDK's workerd shims and running with
   `tracingDisabled` via a `Runner` config.
2. **Agent looped on repeated searches and hit the 12-turn limit with no cart.**
   Fixed by an explicit workflow in the system prompt and a per-run duplicate-call guard
   (`DUPLICATE_CALL`), with a regression test.
3. **Streamed text rendered as dozens of fragments and was duplicated by the final event.**
   Fixed by coalescing consecutive text deltas and suppressing the duplicated final text.

Re-run after fixes: search -> offers -> shortlist with prices -> clarifying question,
with no loop and no error.
