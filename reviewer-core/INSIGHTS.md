# Insights — reviewer-core

Non-obvious findings and gotchas. Add an entry whenever something surprised you,
so the next agent/session doesn't relearn it. Append-only — see the
`engineering-insights` skill for how entries are captured.

## What Works

## What Doesn't Work

## Codebase Patterns

- **2026-06-14** — `reviewPullRequest` already returns `tokensIn`/`tokensOut`/`costUsd` in `ReviewOutcome` — consumers wanting cost should READ it from the outcome, not recompute (zero extra model calls). Cost is accumulated per chunk and goes `null` if ANY chunk lacked a cost (conservative). The OpenRouter provider prefers the real `usage.cost` and falls back to `estimateCost`. Evidence: `reviewer-core/src/review/run.ts:110,184`, `src/llm/openrouter.ts`.
- **2026-12-06** — `PromptAssembly` is a fixed named-slot trace shape (stored in `run_traces`), not a bag of keys: a new prompt section (e.g. `intent`) must NOT add a field to it — it only shows up inside the rendered `user` string. Evidence: `reviewer-core/src/prompt.ts:139`, `server/src/vendor/shared/contracts/trace.ts`.
- **2026-12-06** — Optional prompt sections are omit-when-empty: guard with `parts.X && parts.X.trim().length > 0` before pushing to the user sections (`repoMap`, `callers`, `intent` all do). `INJECTION_GUARD` already names derived intent/scope as untrusted, so don't add intent text to it. Evidence: `reviewer-core/src/prompt.ts:118,122,127`, `:18`.

## Tool & Library Notes

## Recurring Errors & Fixes

## Session Notes

## Open Questions
