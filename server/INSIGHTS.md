# Insights — server

Non-obvious findings and gotchas. Add an entry whenever something surprised you,
so the next agent/session doesn't relearn it. Append-only — see the
`engineering-insights` skill for how entries are captured.

## What Works

## What Doesn't Work

- **2026-12-09** — Product evals: a "report only CRITICAL" prompt edit did NOT raise precision — the agent re-labelled its debatable WARNINGs as CRITICAL instead of dropping them (still false positives in `must_not_flag` zones); only an explicitly bad prompt ("flag every changed line") moved metrics predictably (precision 0.71→0.64, unlabeled 8→22). Structured output runs at `temperature ?? 0`, so re-running the same suite reproduces results to the token — a repeat confirms determinism, not that a delta is real; vary the dataset/prompt, read per-case results. Evidence: `server/src/adapters/llm/anthropic.ts:107`, `specs/eval-pipeline.verification.md` (AC-53).
- **2026-12-06** — Reading a cache table keyed only by `prId` (e.g. `pr_intent` via `getIntent`) before any workspace check leaks data across workspaces: the lab's `IntentService.getOrCompute` only scoped on the cache-miss path. Call `repo.getPull(workspaceId, prId)` → `NotFoundError` first, then read the cache. Evidence: `server/src/modules/intent/service.ts:47`.

## Codebase Patterns

- **2026-11-22** — PR-list FINDINGS counts are a sum over the LATEST review of EACH agent (not the single newest review): reviews are read newest-first, `latestReviewIdsPerAgent` keeps the first per (prId, agentId), then one grouped `count(*)` over findings. Score stays = newest review. Client popover mirrors the same scope (`latestRunFindings`). Evidence: `server/src/modules/pulls/findings.ts`, `server/src/modules/pulls/routes.ts`.

- **2026-06-14** — Shared contracts (`@devdigest/shared`) are vendored as TWO hand-maintained copies — `server/src/vendor/shared/` and `client/src/vendor/shared/` — resolved by tsconfig path alias, NOT auto-synced. Adding a field means editing both in lock-step; the only diffs between copies are comments. Evidence: `server/src/vendor/shared/contracts/trace.ts`, `platform.ts`.
- **2026-06-14** — `completeAgentRun`'s `values` shape is declared in TWO places that must match: the repo fn (`repository/run.repo.ts`) AND the interface wrapper (`repository.ts:151`). Adding a field needs both or typecheck fails.
- **2026-12-06** — New outbound-adapter port recipe (see `WebFetchClient`): interface in `vendor/shared/adapters.ts` (additive), concrete in `adapters/<cat>/`, imported ONLY in `container.ts`, private `_field` + lazy getter honoring `overrides.field`, `field?` in `ContainerOverrides`, and a mock in `adapters/mocks.ts` — all together or typecheck fails. Evidence: `server/src/platform/container.ts:58,85,105`, `server/src/adapters/http/web-fetch.ts`.

## Tool & Library Notes

- **2026-12-07** — Project-context (L05) ported with `context_doc_paths` naming (lab: `attached_doc_paths`); migration is ours `0013_chunky_weapon_omega`. Run-time spec reads go through `project-context/documents.ts` + `path-guard.ts` (throws, supports writes), NOT `platform/contained-read.ts` (returns null, read-only). `reviews.it.test.ts` "runs a review" can flake under parallel `.it.test` load; passes alone. Evidence: `server/src/modules/reviews/run-executor.ts`.

- **2026-12-09** — `estimateCost` returns `null` for any model missing from the static `PRICING` table (Anthropic agents on `claude-sonnet-4-6` were unpriced): every run showed cost "—" and the eval `$2` cost cap could never fire, silently. When switching an agent/feature to a new model, add its price first. Evidence: `server/src/adapters/llm/pricing.ts:24,40`.
- **2026-12-10** — Fastify + zod type provider: a POST with no body reaches the schema as `null`, so an optional body declared `.optional()` returns 422 on every bodiless call — declare it `.nullish()`. Evidence: `server/src/modules/evals/routes.ts:103`.
- **2026-06-14** — New DB columns: edit `db/schema/*.ts`, then `pnpm db:generate` (drizzle-kit) auto-generates `00NN_*.sql`. Never hand-write migration SQL; apply with `pnpm db:migrate`.
- **2026-12-06** — `picomatch(list, { basename: true })` silently stops matching the slash-containing patterns in a mixed list (`**/dist/**` no longer matched `dist/app.js`). Compile two matchers per rule — slash-free patterns with `basename: true`, slash patterns with an explicit `**/` prefix and no basename — and OR them. `dot: true` is needed for `.github`/`.claude`/`.env*`. Evidence: `server/src/modules/reviews/smart-diff/classify.ts:5-7`.
- **2026-12-06** — `latestReviewIdsPerAgent` moved to `modules/_shared/latest-reviews.ts` (re-exported from `pulls/findings.ts`); reuse it for any "latest review of each agent" scope instead of importing across modules — Smart Diff `finding_lines` uses it too. Evidence: `server/src/modules/reviews/smart-diff/build.ts:2`.

- **2026-12-19** — With an empty `DEVDIGEST_CLONE_DIR`, `loadDiff` silently falls back to persisted `pr_files` patches; seed PRs like `acme/payments-api#482` have `pr_files` rows with NULL `patch`, so every run fails "Failed to load PR diff". Pick a demo PR whose `pr_files.patch` is non-null (`select count(patch) from pr_files where pr_id=…`). Evidence: `server/src/modules/_shared/diff-loader.ts`.
- **2026-12-19** — Multi-agent grouping (Jaccard on title tokens, threshold 0.3, line overlap) under-merges real duplicates: on dev-digest#2 three SSRF findings at `routes.ts:172-174` stayed separate (title Jaccard ≈ 0.2) and two `ShareBody` findings at lines 14 vs 15 did not overlap. Tune `TITLE_SIMILARITY_THRESHOLD` / a ±N line tolerance with that run as the fixture. Evidence: `server/src/modules/reviews/multi-agent-grouping.ts`.

## Recurring Errors & Fixes

- **2026-12-06** — `RunLogger` is message-first and has no `warn`: `info(msg, data?)`, `error(msg, data?)` (+ `tool`/`result`). `runLog.info({ prId }, "msg")` gives TS2345 and `runLog.warn(...)` gives TS2339 — use `runLog.info("msg", { prId })` for non-fatal advisories. Evidence: `server/src/platform/run-logger.ts:55,65`.
- **2026-12-06** — Editing `vendor/shared/contracts/platform.ts` with an AI edit tool can swap ASCII `'` string delimiters for curly quotes, causing TS1127 "Invalid character" that fails typecheck in server AND reviewer-core. Curly apostrophes INSIDE the string (e.g. line 55) are fine; check `git diff` for changed delimiters. Evidence: `server/src/vendor/shared/contracts/platform.ts:55`.

- **2026-12-06** — In a git worktree, `DEVDIGEST_CLONE_DIR=./clones` resolves against the worktree's `server/` (no clones there), so `POST /repos/:id/resync` "succeeds" (job `done` in ~10 ms) while `git.sync` failed and the `IndexResult` is swallowed — index stays stale. Set an absolute `DEVDIGEST_CLONE_DIR` (main checkout's `server/clones`) in the worktree `.env`. Evidence: `server/src/platform/config.ts:93-95`, `server/src/modules/repo-intel/service.ts:150-161`.
- **2026-12-06** — `POST /repos/:id/poll` syncs PR metadata only; a PR's changed files are persisted when its detail `GET /pulls/:id` is first fetched. Until then `getPrFiles` is empty, so `/pulls/:id/blast` returns `degraded: no_data` (MCP callers hit this if nobody opened the PR). Evidence: `server/src/modules/pulls/routes.ts:208`, `server/src/modules/blast/service.ts`.

- **2026-12-09** — Anthropic `completeStructured` reprompt (after a schema-invalid tool input) sent plain text after the assistant `tool_use` turn → API 400 "tool_use ids were found without tool_result", so every Anthropic reprompt failed and eval cases showed only `model_error`. Fixed on branch `fix/anthropic-reprompt-tool-result` (PR #14): answer with a `tool_result` block. To diagnose eval `model_error`, read the server log line `eval case error detail` — `executeCase` keeps its result payload-free and passes the provider message only to the `onError` log hook. Evidence: `server/src/adapters/llm/anthropic.ts`, `server/src/modules/evals/execute-case.ts:50,73`.
- **2026-12-10** — Supersedes the 2026-12-07 note: `reviews.it.test.ts` also fails when run ALONE if the machine is loaded (a running `pnpm dev`/`next dev`): `waitForPrRuns` has a hard 10 s timeout and the map-reduce/dual-provider tests take 2.5–10 s. Stop dev servers before judging it; 3/3 green with dev stopped. Evidence: `server/test/helpers/runs.ts:19`.

## Session Notes

## Open Questions


### HW07 · Export to CI (2026-12-20)
- **2026-12-20** (Tool & Library Notes) — fflate `unzipSync` trusts the zip header's declared `originalSize` and grows its buffer without a limit: a 1 MB zip can inflate to ~1 GB RAM. For untrusted archives use streaming `Unzip` + `UnzipInflate` with a byte counter in `ondata`, push in small chunks, reject duplicate entry names and enforce a total cap. Evidence: `server/src/modules/ci/ingest-validate.ts` (unzipArtifact).
- **2026-12-20** (What Doesn't Work) — validating a user-edited GitHub Actions workflow was bypassed twice (blocklist, then a YAML allow-list): contexts are case-insensitive (`SECRETS.X`), a `}}` inside a string literal hides the rest of an expression from a lazy regex, and `shell:`/`with:`/`node -e` allow exfiltration. What worked: accept only the generated workflow (D-12). Evidence: `server/src/modules/ci/files.ts`, `specs/export-to-ci.md` D-12.
- **2026-12-20** (Codebase Patterns) — agent-runner bundles `server/src/vendor/shared` via alias, so ANY shared change (even another feature's contract after a rebase) changes `agent-runner/dist/index.js`; a runner already exported to a target repo becomes older than the studio's without a `workflow_version` change (out-of-date only tracks the manifest). Evidence: quick-blog#2 runner blob ≠ local dist after rebase on c2df920.
- **2026-12-20** (Recurring Errors & Fixes) — the "skip with notice until setup PR is merged" guard does not fire when the target repo's base already has a legacy `.devdigest/runner/index.js`: the job runs the OLD runner with the OLD manifests from base (base-commit checkout), and ingest rejects those runs as `agent_not_found`. Remove legacy `.devdigest/` + `devdigest.yml` in the export PR. Evidence: quick-blog runs 50479044480, 50605071924.
- **2026-12-20** (Codebase Patterns) — supersedes the 2026-12-19 grouping note: threshold tuned to 0.15 + ±1 line tolerance (spec amendment 1); the dev-digest#2 demo regroups 8 → 5 and is the unit-test fixture. Evidence: `server/src/modules/reviews/multi-agent-grouping.test.ts`.
- **2026-12-20** (Recurring Errors & Fixes) — after rebasing a branch whose migration had the same number as the merged one, regenerate it with `pnpm db:generate` (becomes the next number, same SQL) and re-book the dev DB: apply the merged migration's SQL, then point the old `drizzle.__drizzle_migrations` row at the new file's hash/`when` — drizzle only applies migrations newer than the last booked `created_at`, so a plain `db:migrate` would skip one and fail the other. Evidence: `server/src/db/migrations/0017_tough_lockheed.sql`.
