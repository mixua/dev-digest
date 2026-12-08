# Insights — server

Non-obvious findings and gotchas. Add an entry whenever something surprised you,
so the next agent/session doesn't relearn it. Append-only — see the
`engineering-insights` skill for how entries are captured.

## What Works

## What Doesn't Work

- **2026-12-06** — Reading a cache table keyed only by `prId` (e.g. `pr_intent` via `getIntent`) before any workspace check leaks data across workspaces: the lab's `IntentService.getOrCompute` only scoped on the cache-miss path. Call `repo.getPull(workspaceId, prId)` → `NotFoundError` first, then read the cache. Evidence: `server/src/modules/intent/service.ts:47`.

## Codebase Patterns

- **2026-11-22** — PR-list FINDINGS counts are a sum over the LATEST review of EACH agent (not the single newest review): reviews are read newest-first, `latestReviewIdsPerAgent` keeps the first per (prId, agentId), then one grouped `count(*)` over findings. Score stays = newest review. Client popover mirrors the same scope (`latestRunFindings`). Evidence: `server/src/modules/pulls/findings.ts`, `server/src/modules/pulls/routes.ts`.

- **2026-06-14** — Shared contracts (`@devdigest/shared`) are vendored as TWO hand-maintained copies — `server/src/vendor/shared/` and `client/src/vendor/shared/` — resolved by tsconfig path alias, NOT auto-synced. Adding a field means editing both in lock-step; the only diffs between copies are comments. Evidence: `server/src/vendor/shared/contracts/trace.ts`, `platform.ts`.
- **2026-06-14** — `completeAgentRun`'s `values` shape is declared in TWO places that must match: the repo fn (`repository/run.repo.ts`) AND the interface wrapper (`repository.ts:151`). Adding a field needs both or typecheck fails.
- **2026-12-06** — New outbound-adapter port recipe (see `WebFetchClient`): interface in `vendor/shared/adapters.ts` (additive), concrete in `adapters/<cat>/`, imported ONLY in `container.ts`, private `_field` + lazy getter honoring `overrides.field`, `field?` in `ContainerOverrides`, and a mock in `adapters/mocks.ts` — all together or typecheck fails. Evidence: `server/src/platform/container.ts:58,85,105`, `server/src/adapters/http/web-fetch.ts`.

## Tool & Library Notes

- **2026-12-07** — Project-context (L05) ported with `context_doc_paths` naming (lab: `attached_doc_paths`); migration is ours `0013_chunky_weapon_omega`. Run-time spec reads go through `project-context/documents.ts` + `path-guard.ts` (throws, supports writes), NOT `platform/contained-read.ts` (returns null, read-only). `reviews.it.test.ts` "runs a review" can flake under parallel `.it.test` load; passes alone. Evidence: `server/src/modules/reviews/run-executor.ts`.

- **2026-06-14** — New DB columns: edit `db/schema/*.ts`, then `pnpm db:generate` (drizzle-kit) auto-generates `00NN_*.sql`. Never hand-write migration SQL; apply with `pnpm db:migrate`.
- **2026-12-06** — `picomatch(list, { basename: true })` silently stops matching the slash-containing patterns in a mixed list (`**/dist/**` no longer matched `dist/app.js`). Compile two matchers per rule — slash-free patterns with `basename: true`, slash patterns with an explicit `**/` prefix and no basename — and OR them. `dot: true` is needed for `.github`/`.claude`/`.env*`. Evidence: `server/src/modules/reviews/smart-diff/classify.ts:5-7`.
- **2026-12-06** — `latestReviewIdsPerAgent` moved to `modules/_shared/latest-reviews.ts` (re-exported from `pulls/findings.ts`); reuse it for any "latest review of each agent" scope instead of importing across modules — Smart Diff `finding_lines` uses it too. Evidence: `server/src/modules/reviews/smart-diff/build.ts:2`.

## Recurring Errors & Fixes

- **2026-12-06** — `RunLogger` is message-first and has no `warn`: `info(msg, data?)`, `error(msg, data?)` (+ `tool`/`result`). `runLog.info({ prId }, "msg")` gives TS2345 and `runLog.warn(...)` gives TS2339 — use `runLog.info("msg", { prId })` for non-fatal advisories. Evidence: `server/src/platform/run-logger.ts:55,65`.
- **2026-12-06** — Editing `vendor/shared/contracts/platform.ts` with an AI edit tool can swap ASCII `'` string delimiters for curly quotes, causing TS1127 "Invalid character" that fails typecheck in server AND reviewer-core. Curly apostrophes INSIDE the string (e.g. line 55) are fine; check `git diff` for changed delimiters. Evidence: `server/src/vendor/shared/contracts/platform.ts:55`.

- **2026-12-06** — In a git worktree, `DEVDIGEST_CLONE_DIR=./clones` resolves against the worktree's `server/` (no clones there), so `POST /repos/:id/resync` "succeeds" (job `done` in ~10 ms) while `git.sync` failed and the `IndexResult` is swallowed — index stays stale. Set an absolute `DEVDIGEST_CLONE_DIR` (main checkout's `server/clones`) in the worktree `.env`. Evidence: `server/src/platform/config.ts:93-95`, `server/src/modules/repo-intel/service.ts:150-161`.
- **2026-12-06** — `POST /repos/:id/poll` syncs PR metadata only; a PR's changed files are persisted when its detail `GET /pulls/:id` is first fetched. Until then `getPrFiles` is empty, so `/pulls/:id/blast` returns `degraded: no_data` (MCP callers hit this if nobody opened the PR). Evidence: `server/src/modules/pulls/routes.ts:208`, `server/src/modules/blast/service.ts`.

## Session Notes

## Open Questions

