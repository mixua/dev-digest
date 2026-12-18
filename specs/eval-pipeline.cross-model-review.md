# Cross-model review of eval-pipeline.plan.md

- **Reviewer model:** `google/gemini-3.1-pro-preview` (Google family; spec/plan authored by Anthropic Claude) via OpenRouter, role "staff engineer".
- **Input:** `specs/eval-pipeline.md` + `specs/eval-pipeline.plan.md` + `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md` — no conversation context.
- **Usage:** 34,595 in / 3,169 out tokens, $0.107.
- **Checklist:** AC coverage, risks, task order, onion boundaries, unnecessary complexity.
- **AC coverage verdict:** all AC groups (AC-1..53) covered by a task and a test.

## Findings and decisions

| # | Severity | Finding | Decision |
|---|---|---|---|
| 1 | high | T7 calls `reviewPullRequest` from `modules/reviews/run-executor.ts` — cross-module import | **Rejected.** `reviewPullRequest` is reviewer-core's public API (`reviewer-core/src/review/run.ts:128`), not a module internal. Shared prep helpers already move to `modules/_shared` in T4. |
| 2 | medium | Results are persisted only after the loop — a restart mid-run loses paid-for cases | **Accepted** (spec amendment 1). Each case's result row is written right after the case; run metrics/status at the end; an interrupted run keeps its written results. |
| 3 | low | Cases over the 50-case cap are `skipped` only in memory → UI shows "never run" | **Accepted** (spec amendment 1). Over-cap cases are persisted as `skipped` results with reason `case_cap`. |
| 4 | low | `onConflictDoNothing({ target: sourceFindingId })` may be flaky without a named constraint | **Rejected.** Postgres infers the arbiter index from the unique column; standard Drizzle pattern. |

Planner spec gaps A1–A10 were resolved in the same spec amendment 1.
