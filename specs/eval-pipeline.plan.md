# Implementation Plan: Eval Pipeline (product regression harness for review agents)

## SPEC GAPS (Amendment 2) → labelled assumptions
These are planned around; the spec is amended through spec-creator, not here.
- **B1 Skill case row status.** AC-70 reuses the AC-13 row layout, but a skill run has two result rows per case (control, treatment). → The row status, caption and `X / Y passing` badge come from the **treatment** arm of the latest skill run. Control appears only in the run view.
- **B2 By-id case routes vs AC-76.** AC-76 says skill cases are "reachable only through their skill", but `GET/PATCH/DELETE /eval-cases/:id` are owner-agnostic. → Keep the by-id routes for both kinds, guarded by owner existence: agent → `case_not_found` if the agent is gone, skill → `case_not_found` if the skill is gone. Every **owner-scoped** route filters by `owner_kind`: agent case list, agent per-case Run (`case_id` of a skill case → 404 `case_not_found`), skill list/run. `GET /eval-runs/:id` returns both kinds (spec Contracts).
- **B3 Manual PR meta shape (AC-67, AC-69).** A manual case has no repo, PR number or author. → Add a new `EvalManualMeta {title: string|null, description: string|null}`; `EvalCaseRecord.input_meta` becomes `EvalPrMeta | EvalManualMeta | null`.
  - Task framing: a manual case uses a neutral line ("Review the following change."), with `Title: <title>` only when a title was given. There is never a PR number or author.
  - The description section is present only when a description was given. With no meta at all, there is neither a title nor a description (AC-69 as written).
- **B4 SkillEditor tab label (AC-48).** The exception names only the AgentEditor tab. SkillEditor tab labels are hardcoded in `SkillEditor.tsx` (`label: "Config"`, …). → Follow that existing pattern (`label: "Evals"`) and flag it for the next spec touch.
- **B5 `429 rate_limited` envelope (AC-61).** `@fastify/rate-limit` errors fall through the app's error handler as `internal_error` with status 429. → The dry-run routes set `errorResponseBuilder` to return an `AppError('rate_limited', …, 429)`, keyed by workspace (as `brief/routes.ts` does). Rate limiting is off under `NODE_ENV=test`, so 429 is checked live with curl.
- **B6 Recent runs table (AC-46) and skill runs.** → "Recent eval runs · all agents" lists agent runs only (`owner_kind='agent'`); skill runs appear in the Skills section and the skill tab (D-14: never mixed).
- **B7 Disabled skill.** → A skill with `enabled=false` can still be evaluated; the run is isolated from any agent, so `enabled` is irrelevant.
- **B8 Skill-run storage (plan choice, not a spec change).** For a skill run, the existing headline columns (`recall`, `precision`, `citation_accuracy`, `passed`, `total`, tokens, cost) hold the **treatment** arm. Control, Δ and per-arm stats live in new jsonb columns, so the existing agent-run readers stay correct.

## Overview
Turn decided findings into frozen eval cases, run an agent's current config over all confirmed cases
(one review pass per case, same grounding gate), and score the run with a pure, zero-LLM function.
Show metrics, history, Compare (deltas and prompt diff) in an AgentEditor Evals tab and a sidebar Eval
Dashboard. A narrow `verify:l06` gate proves scoring, snapshot isolation and contract parity.
Source: `specs/eval-pipeline.md` (SPEC-2026-12-09-eval-pipeline, approved + Amendments 1 and 2, AC-1..AC-78, D-1..D-14).
Status: T1–T14 (AC-1..AC-56) are done and committed. Phase 7 (T15–T25) plans Amendment 2 (`bb2c980`).
Extra constraints: HW06 addendum §B.1 (verify:l06) and §B.2 (schema).

## Execution mode
multi-agent (parallel). Implementer sub-agents run on Sonnet in the same worktree, with no
per-agent worktree isolation. Owned paths inside a wave are disjoint, and contracts and schema
come first. The main session reviews each wave's diff before the next wave starts.

## Requirements (verified)
- R-case (case creation): AC-1..AC-12 · R-set (case set management): AC-13..AC-16 · R-run (running an eval): AC-17..AC-32
- R-score (scoring): AC-33..AC-36 · R-view (runs and Compare): AC-37..AC-44 · R-nav (navigation and dashboard): AC-45..AC-48
- R-sec (security and contracts): AC-49..AC-51 · R-deliv (manual delivery): AC-52, AC-53
- Amendment 1: R-lifecycle AC-54 (agent delete), AC-55 (progressive per-case results), AC-56 (case_cap rows); changed AC-13, 15, 26, 29, 30, 31, 38, 40, 44, 46, 48.
- Each AC is mapped to a task and a test in the traceability table at the end.
- The former gaps A1..A10 are now spec text (Amendment 1); the labels stay in tasks as short references.

## Resolved by spec amendment 1
Gaps A1–A10 were resolved exactly as assumed (spec §Amendments, commit `f781afd`); the labels stay in tasks as references:
- A1 envelope `{error:{code,message,details}}` · A2 `GET /eval-agents` (AC-46) · A3 reasons `time_cap|cost_cap|case_cap|all_errored|interrupted` (AC-29)
- A4 delta baseline = latest earlier `completed`/`partial` run with the same `dataset_version` (AC-38, AC-44) · A5 expected N / got M (AC-13, AC-40)
- A6 PATCH strips read-only fields, `validation_error`, status → `confirmed` only (AC-15) · A7 sidebar + tab label exceptions (AC-48)
- A8 stale run derived at read time, nothing written (AC-30) · A9 timeout cannot abort; late cost not counted (AC-26) · A10 agent delete → runs deleted, cases 404 (AC-54)
- Cross-model review (`specs/eval-pipeline.cross-model-review.md`): #2 progressive per-case results → AC-55 (T5, T7, T8); #3 over-cap cases persisted as `skipped/case_cap` → AC-56 (T5, T7, T8, T12); #1 and #4 rejected.

Recommendations (planner's choice, unchanged):
- **Rec1 Shared prep instead of cross-module imports.** Move `loadDiff`/`diffFromPrFiles` to `modules/_shared/diff-loader.ts` and `taskLine`/`formatSkillForPrompt` to `modules/_shared/review-prompt.ts`, keeping re-exports at the old paths. This follows the `latest-reviews` precedent in server/INSIGHTS.md. The eval module then shares the product prompt framing (D-7) and diff loading with no `evals → reviews` edge.
- **Rec2 Reuse the engine unchanged.** `reviewPullRequest` already returns `review.findings` (kept), `dropped` (with reasons), tokens and cost, and a single-file diff always runs single-pass. **reviewer-core needs no change.** For the range check (AC-12), parse the stored fragment and test the range against the hunk lines. One way is `groundFindings([syntheticFinding], fragmentDiff)`, so the rule is the gate's own.
- **Rec3 Parity test by schema block.** The `knowledge.ts` and `eval-ci.ts` copies legitimately differ: server-only `AgentManifest`, `AgentVersionConfig`, `openrouter`. So the parity test extracts each named `export const X = …;` source block from both copies and compares the text block by block. New shapes go in a **new** file `contracts/eval-suite.ts`, which must be byte-identical in both copies. This needs no cross-package zod import.
- **Rec4 Execution limits as injectable params.** Inject `limits` (`caseTimeoutMs`, `runTimeMs`, `costCapUsd`, `maxCases`) and `now()` into the executor, with the spec values as defaults. AC-26 and AC-27 can then be tested without real waits.

## Constraints (every task)
- **Client imports only types from `@devdigest/shared`.** A runtime value import passes tests and typecheck, then breaks Next with a 500 (client/INSIGHTS 2026-11-21). Enums, labels and orderings are redeclared locally.
- **Modules are registered statically** in `server/src/modules/index.ts`, with one import and one entry. There is no autoload.
- **ESM:** every relative import ends in `.js` (server and reviewer-core).
- **Onion layering** (skill `onion-architecture`):
  - `routes.ts` (zod schema → one service call) → `*-service.ts` (orchestration via `container.*`) → `repository.ts`, the only eval file that imports `db/schema` and `drizzle-orm`.
  - External SDK and LLM access goes only through `container.llm(provider)`.
  - The eval module never imports another module's internals. It reads through `container.reviewRepo`, `container.agentsRepo` and `modules/_shared/*`.
  - reviewer-core stays pure and is not edited.
- **Schema is additive only:**
  - edit `server/src/db/schema/eval.ts`, then run `cd server && pnpm db:generate`. That produces `0014_*.sql`; never write SQL by hand and never hand-edit `server/src/db/migrations/`;
  - do not rename or delete template tables, columns or contracts;
  - **CHECKPOINT:** show the schema diff and the generated SQL to the user **before** `pnpm db:migrate`.
- **Zod contracts** change identically in `server/src/vendor/shared/contracts/` and `client/src/vendor/shared/contracts/`. AI edit tools can swap ASCII quotes for curly ones (TS1127, server/INSIGHTS), so `cmp` the new file and check `git diff`.
- **Client** follows the `frontend-architecture`, `react-best-practices` and `next-best-practices` skills:
  - add `"use client"` only where needed;
  - data fetching goes in hooks;
  - colocate code; promote it to `src/components/eval/` only when there are two consumers.
- **i18n:**
  - eval strings go in `client/messages/en/eval.json`, reusing `dashboard.*`, `caseEditor.*` and `evalsTab.*`. A missing key renders the raw key;
  - numbers use `"en-US"` formatting (client/INSIGHTS);
  - every UI task (T11–T13) adds to its Acceptance: `grep -rnE '>[A-Z][a-z]+[^<{]*<' <owned tsx>` finds no hardcoded user-visible labels (AC-48).
  - colours: `--ok`, `--crit`, `--text-muted`, and never colour alone (icon or arrow plus text).
- **`client pnpm build` writes into the dev server's `.next/`.** Stop `pnpm dev` before building and restart it afterwards.
- **Untrusted text.** Case name and notes, finding titles and rationale, and the system prompt render as text only: no `dangerouslySetInnerHTML`, no Markdown for prompt diff lines. The case name, notes, expectation and case id never enter model-bound messages (AC-20).
- **Worktree DB.** The Docker Postgres may be shared with the main checkout, so check `server/.env` `DATABASE_URL` before `db:migrate`. If the worktree reads PR diffs from git, set an absolute `DEVDIGEST_CLONE_DIR` (server/INSIGHTS).

## Affected modules & contracts
- **server:**
  - new module `server/src/modules/evals/`: `scoring.ts`, `snapshot.ts`, `repository.ts`, `mappers.ts`, `case-service.ts`, `run-service.ts`, `run-executor.ts`, `routes.ts`;
  - plus one line in `modules/index.ts`;
  - `_shared/diff-loader.ts` and `_shared/review-prompt.ts`, moved out of reviews with re-exports left behind;
  - the findings read model gains `eval_case_id`;
  - `verify:l06` script.
- **db:** `server/src/db/schema/eval.ts` (additive), the `server/src/db/schema.ts` barrel, and the generated migration `0014_*`.
- **client:**
  - `lib/hooks/evals.ts`;
  - `src/components/eval/` (metric cards, run meta, utils);
  - FindingCard action and preview modal;
  - AgentEditor Evals tab;
  - `/eval` and `/eval/[agentId]` dashboard;
  - nav item;
  - `eval.json` keys.
- **reviewer-core:** none.
- **Contracts (explicit callout):**
  - **New** file `contracts/eval-suite.ts` in both copies, exported from both `index.ts` barrels.
  - **Edit to an existing contract:** `review-api.ts` `FindingRecord` gains `eval_case_id: z.string().nullish()`, in both copies.
    - Additive. `.nullish()` keeps the existing client fixtures and the accept/dismiss responses valid.
    - The server always sends a value, at least `null`.
  - Template contracts (`EvalRun`, `EvalCase`, `EvalRunRecord`, `EvalDashboard`, …) stay untouched.

## Architecture changes
- **Domain (pure, no I/O):**
  - `evals/scoring.ts`: `scoreRun(cases, results) → { perCase, metrics, passed, total }`;
  - `evals/snapshot.ts`:
    - `datasetVersion` and `promptHash`/`skillHash` (sha256 via `node:crypto`);
    - `buildConfigSnapshot`;
    - `extractFragment` (`sliceDiff` + the 60,000-character cap);
    - `rangeInFragment`;
    - `defaultCaseName`.
- **Infrastructure:**
  - `evals/repository.ts` (Drizzle), the only eval file that touches `db/schema`;
  - an exported `EvalStore` interface, so tests can inject an in-memory store;
  - `evals/mappers.ts` (row → contract DTO, stale→interrupted derivation per A8).
- **Application:**
  - `evals/case-service.ts`: preview, create, list, update, delete;
  - `evals/run-service.ts`: pre-checks → snapshot → insert run → fire-and-forget `RunExecutor.execute`; list, detail, recent, agent summaries;
  - `evals/run-executor.ts`: sequential loop, `reviewPullRequest` per case, timeout and caps, `scoreRun`, persist results, one structured log entry.
- **Presentation:** `evals/routes.ts`, thin handlers whose zod `params`/`body`/`response` schemas are the shared contracts.
- **Client:**
  - App Router pages `app/eval/page.tsx` and `app/eval/[agentId]/page.tsx` (client components, like `agents/[id]/page.tsx`);
  - an Evals tab under `AgentEditor/_components/EvalsTab/`;
  - shared pieces in `src/components/eval/`.

## Wave DAG
```mermaid
flowchart LR
  subgraph W1[Wave 1]
    T1[T1 schema+migration ⛳checkpoint]
    T2[T2 contracts+parity]
    T3[T3 scoring+snapshot pure]
  end
  subgraph W2[Wave 2]
    T4[T4 shared prep + finding read model]
    T5[T5 eval repository+mappers]
    T10[T10 client hooks+shared eval UI+i18n]
  end
  subgraph W3[Wave 3]
    T6[T6 case service]
    T7[T7 run service+executor]
    T11[T11 FindingCard action+preview]
    T12[T12 AgentEditor Evals tab]
    T13[T13 Eval Dashboard+Compare+nav]
  end
  T1-->T4 & T5
  T2-->T4 & T5 & T10
  T3-->T6 & T7
  T4-->T6 & T7
  T5-->T6 & T7
  T10-->T11 & T12 & T13
  T6-->T8[T8 routes+it tests]
  T7-->T8
  T8-->T9[T9 verify:l06]
  T9-->T14[T14 final verification]
  T11 & T12 & T13-->T14
```
The waves run as follows:
- **W1:** {T1, T2, T3}, with the T1 checkpoint before `db:migrate`;
- **W2:** {T4, T5, T10};
- **W3:** {T6, T7, T11, T12, T13};
- **W4:** T8;
- **W5:** T9;
- **W6:** T14.

The client tasks T11–T13 build against the contracts with mocked hooks, and their live checks run after T8.

| Task | Wave | Depends-on | ACs | Proving test(s) |
|---|---|---|---|---|
| T1 schema + migration | 1 | none | 9, 16, 54 (DB side) | `evals.it.test.ts` › unique source finding; `eval-migrations.it.test.ts` |
| T2 contracts + parity | 1 | none | 50 | `server/test/eval-contracts-parity.test.ts` |
| T3 scoring + snapshot (pure, test-first) | 1 | none | 8, 12, 23, 24, 33, 34, 35, 36 | `server/src/modules/evals/scoring.test.ts`, `server/src/modules/evals/snapshot.test.ts` |
| T4 shared prep + finding read model | 2 | T1, T2 | 10 (server) | `server/test/reviews-helpers.test.ts` (extended) |
| T5 eval repository + mappers | 2 | T1, T2 | 9, 30, 54, 55, 56 (store/mapping) | `server/src/modules/evals/mappers.test.ts` |
| T6 case service | 3 | T2, T3, T4, T5 | 2–9, 11–16, 49, 54 | `server/test/eval-case-service.test.ts` |
| T7 run service + executor | 3 | T2, T3, T4, T5 | 17–32, 49, 55, 56 | `server/test/eval-run-executor.test.ts`, `server/test/eval-run-snapshot.test.ts` |
| T8 routes + registration + it tests | 4 | T6, T7 | 3, 4, 5, 9, 11, 14, 16, 19, 28, 30, 31, 49, 50, 54, 55, 56 | `server/test/evals.it.test.ts`, `server/test/eval-migrations.it.test.ts` |
| T9 verify:l06 | 5 | T2, T3, T7, T8 | 51 | `cd server && pnpm verify:l06` |
| T10 client data + shared eval UI + i18n | 2 | T2 | 36 (UI), 38, 39, 48 | `client/src/components/eval/eval.utils.test.ts`, `MetricCards.test.tsx` |
| T11 FindingCard action + preview | 3 | T10 | 1, 2, 4 (label), 10 | `FindingCard.test.tsx` (extended), `EvalCasePreviewModal.test.tsx` |
| T12 AgentEditor Evals tab | 3 | T10 | 13, 14, 15, 16, 19, 37, 38, 39, 56 | `EvalsTab.test.tsx` |
| T13 Eval Dashboard + Compare + nav | 3 | T10 | 39–47 | `EvalDashboard.test.tsx`, `AgentEvalView.test.tsx`, `CompareModal.test.tsx`, `prompt-diff.test.ts`, `RunDetailModal.test.tsx`, `nav.test.ts` |
| T14 final verification + manual delivery | 6 | all | 52, 53 + all gates | command list + manual Evals tab / Compare checks |

## Phased tasks

### Phase 1 — Foundations (Wave 1, parallel)

- [x] **T1 schema + migration [AC-9, AC-16, AC-54]** → AC-9 (unique `source_finding_id`), AC-16 (`case_id ON DELETE SET NULL` on results), AC-54 (`eval_runs.agent_id` and `eval_run_results.run_id` cascade) → `server/test/evals.it.test.ts` › *raw duplicate insert violates unique*, `server/test/eval-migrations.it.test.ts`.
  - **AC-IDs:** AC-9, AC-16, AC-54 (DB guarantees; the behaviour is closed in T6/T8)
  - **Action:** edit `server/src/db/schema/eval.ts` additively. Postgres types: `timestamptz`, `text`, `jsonb`.
    - `evalCases`, add:
      - `expectation` text enum `must_find|must_not_flag`, NOT NULL, default `'must_find'`;
      - `status` text enum `draft|confirmed`, NOT NULL, default `'draft'`;
      - `file` text, `startLine` int, `endLine` int, `severity` text, `category` text (all nullable: template- and skill-owned rows may lack them);
      - `sourceFindingId` uuid FK `findings.id` ON DELETE SET NULL, **`.unique()`**;
      - `sourcePrId` uuid FK `pull_requests.id` ON DELETE SET NULL;
      - `createdAt` and `updatedAt` timestamptz NOT NULL, default now;
      - index `(workspace_id, owner_kind, owner_id)`.
    - `evalRuns` becomes the suite run (it is unused anywhere, checked with grep):
      - `caseId` drops `.notNull()` (it stays as a template column; suite runs leave it null);
      - add `workspaceId` uuid FK `workspaces` cascade, and `agentId` uuid FK `agents.id` ON DELETE CASCADE (A10). Both are nullable for additivity, and the app always sets them;
      - add `status` text enum `running|completed|partial|failed`, NOT NULL, default `'running'`;
      - add `statusReason` text, `datasetVersion` text, `agentConfig` jsonb, `model` text;
      - add `invalidCitations`, `unlabeled`, `passed`, `total`, `tokensIn` and `tokensOut` int, plus `finishedAt` timestamptz;
      - reuse the existing nullable `ranAt` (as started_at), `recall`, `precision`, `citationAccuracy`, `durationMs` and `costUsd`;
      - indexes `(agent_id, ran_at)` and `(workspace_id, ran_at)`.
    - New `evalRunResults`:
      - `id` uuid PK; `runId` FK `eval_runs` cascade, NOT NULL; `caseId` FK `eval_cases` ON DELETE SET NULL;
      - `position` int NOT NULL; `caseSnapshot` jsonb NOT NULL; `outcome` text enum `pass|fail|error|skipped`, NOT NULL; `passed` boolean NOT NULL;
      - `errorReason` text; `findings` jsonb NOT NULL default `[]`; `missed` boolean NOT NULL default false; `dropped` jsonb NOT NULL default `[]`;
      - `tokensIn` int, `tokensOut` int, `costUsd` double, `durationMs` int;
      - indexes `run_id` and `case_id`.
    - Export `evalRunResults` from the `server/src/db/schema.ts` barrel.
    - Run `cd server && pnpm db:generate`. It must produce one `0014_*.sql` plus meta. If drizzle-kit asks a rename question, **stop**: that means a non-additive diff.
    - **⛳ CHECKPOINT:** stop and report `git diff server/src/db/schema/eval.ts` and the full `0014_*.sql` to the main session, which shows them to the user. `pnpm db:migrate` runs only after the user approves (the main session runs it, or re-dispatches).
  - **Module/Type:** server / backend (infra) · **Skills:** drizzle-orm-patterns, postgresql-table-design, onion-architecture
  - **Owned paths:**
    - `server/src/db/schema/eval.ts`, `server/src/db/schema.ts`
    - `server/src/db/migrations/0014_*.sql`, `server/src/db/migrations/meta/*` (generated only)
  - **Depends-on:** none · **Risk:** high (migration on a possibly shared DB)
  - **Known gotchas:**
    - never hand-edit the generated SQL;
    - the template `EvalRunRecord.case_id` contract stays non-null and unused; leave it;
    - Postgres does not auto-index FK columns, so the indexes above are required.
  - **Acceptance:**
    - `cd server && pnpm typecheck` green;
    - the SQL contains only `ALTER TABLE … ADD COLUMN`, `ALTER COLUMN "case_id" DROP NOT NULL`, `CREATE TABLE "eval_run_results"`, `CREATE INDEX`, `ADD CONSTRAINT` (FK and unique), with **no** `DROP TABLE`/`DROP COLUMN`/`RENAME`;
    - after approval, `pnpm db:migrate` exits 0.

- [x] **T2 contracts + parity [AC-50]** → AC-50 → `server/test/eval-contracts-parity.test.ts`.
  - **AC-IDs:** AC-50 (plus shapes for every endpoint)
  - **Action:**
    1. Create `contracts/eval-suite.ts` in **both** copies, byte-identical, and add `export * from './contracts/eval-suite.js';` to both `vendor/shared/index.ts`. First grep the barrel for name collisions.
       - Enums: `EvalExpectation`, `EvalCaseStatus`, `EvalCaseOutcome`, `EvalRunStatus`, `EvalRunStatusReason` (A3), `EvalFindingClassification`.
       - `EvalPrMeta {repo_full_name, pr_number, title, author, description|null}`.
       - `EvalCaseRecord`: the template fields, plus the T1 fields, plus `latest: {run_id, outcome, expected:int, got:int}|null` (A5).
       - `EvalCasePreview`, `CreateEvalCaseBody {name?, start_line?, end_line?, notes?}`, `CreateEvalCaseResponse {case, created}`.
       - `UpdateEvalCaseBody {name?, notes?, start_line?, end_line?, expectation?, status?: z.literal('confirmed')}`.
       - `EvalMetrics {recall|null, precision|null, citation_accuracy|null (all [0,1]), invalid_citations:int, unlabeled:int}`.
       - `EvalAgentConfigSnapshot {agent_version, prompt_version, system_prompt, provider, model, strategy, skills:{name, content_hash}[]}`.
       - `EvalSuiteRun {id, agent_id, agent_name|null, status, status_reason|null, dataset_version, agent_config, model, metrics, passed, total, tokens_in, tokens_out, cost_usd|null, duration_ms|null, started_at, finished_at|null}`.
       - `EvalCaseResult {id, case_id|null, case_snapshot{name, expectation, file, start_line, end_line}, outcome, passed, error_reason|null, findings:{finding: Finding, classification}[], missed, dropped:{finding: Finding, reason}[], tokens_in, tokens_out, cost_usd|null, duration_ms}`.
       - `EvalSuiteRunDetail = EvalSuiteRun.extend({results})`, `StartEvalRunResponse {run_id, status: z.literal('running')}`.
       - `EvalAgentSummary {agent_id, name, model, cases_total, confirmed_total, runs_total, latest_run|null}` (A2).
       - List wrappers `EvalCaseList`, `EvalRunList`, `EvalAgentSummaryList`, and `EvalOk {ok: z.literal(true)}`.
       - Line ints: `.int().min(1)`. Name: `.min(1).max(200)`. Notes: `.max(2000)`.
    2. Add `eval_case_id: z.string().nullish()` to `FindingRecord` in both `review-api.ts` copies.
    3. Write the parity test:
       - read both copies of `knowledge.ts`, `eval-ci.ts`, `eval-suite.ts` and `review-api.ts` as text;
       - extract the `export const <Name> = … ;` block for each name in [EvalPerTrace, EvalRun, EvalOwnerKind, EvalCase, EvalCaseInput, EvalRunRecord, EvalRunResult, EvalTrendPoint, EvalDashboard, FindingRecord, plus **every** `export const` in `eval-suite.ts`, enumerated by regex];
       - assert the server and client blocks are equal, and that each block exists;
       - also assert `eval-suite.ts` is byte-identical;
       - plus two parse cases: `EvalMetrics` accepts `recall: null` and rejects `1.2`; `UpdateEvalCaseBody` strips `input_diff`.
  - **Module/Type:** server+client / core · **Skills:** zod, typescript-expert
  - **Owned paths:**
    - `server/src/vendor/shared/contracts/{eval-suite.ts,review-api.ts}`, `client/src/vendor/shared/contracts/{eval-suite.ts,review-api.ts}`
    - `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/index.ts`
    - `server/test/eval-contracts-parity.test.ts`
  - **Depends-on:** none · **Risk:** medium (shared contract; explicit callout above)
  - **Known gotchas:**
    - the `knowledge.ts` and `eval-ci.ts` copies differ outside the eval blocks, so never compare whole files;
    - watch for curly quotes (TS1127);
    - `Finding` is imported from `./findings.js` inside the contract.
  - **Acceptance:**
    - `cmp server/src/vendor/shared/contracts/eval-suite.ts client/src/vendor/shared/contracts/eval-suite.ts` succeeds;
    - `cd server && pnpm typecheck && pnpm exec vitest run test/eval-contracts-parity.test.ts test/shared-contracts-sync.test.ts` green;
    - `cd client && pnpm typecheck` green;
    - deliberately editing one block in the client copy turns the parity test red (verify once, then revert).

- [x] **T3 scoring + snapshot, pure and test-first [AC-8, AC-12, AC-23, AC-24, AC-33, AC-34, AC-35, AC-36]** → AC-33..36 → `server/src/modules/evals/scoring.test.ts`; AC-8, AC-12, AC-23, AC-24 → `server/src/modules/evals/snapshot.test.ts`.
  - **AC-IDs:** AC-8, AC-12, AC-23, AC-24, AC-33, AC-34, AC-35, AC-36
  - **Action, in this order:**
    1. **Write `scoring.test.ts` first, table-driven. It must be red before step 2.** Cases:
       - boundary overlap: case 10–12 vs finding 12–14 → match;
       - finding 13–15 vs case 10–12 → no match (adjacent line);
       - other file → no match;
       - dropped finding → no match (scoring sees only kept findings);
       - empty findings → `must_find` fails, precision `null`, citation `null`;
       - only `must_not_flag` cases → recall `null`;
       - a `must_not_flag` hit → `false_positive`, case fails, precision drops (e.g. 1 match + 1 FP → 0.5);
       - `error`/`skipped` → not passed, and a `must_find` counts as a miss in the recall denominator;
       - citation_accuracy = kept / (kept + dropped) over executed cases; invalid_citations = Σ dropped;
       - `unlabeled` counted and excluded from precision.
       - **Mandatory zero-LLM test (AC-33):** `it('scoring makes 0 LLM calls')` creates a `MockLLMProvider` (`src/adapters/mocks.ts`), runs `scoreRun` over a fixture, and asserts `llm.calls.length === 0` and `scoreRun.length === 2` and `scoreCase.length === 2` (data-only signatures).
       - `scoreCase` on a `skipped` run → outcome `skipped`, not passed; a skipped `must_find` stays in the recall denominator (AC-56).
    2. Implement `scoring.ts` with local, data-only types:
       - `ScoredCase {id, expectation, file, start_line, end_line}`;
       - `CaseRun {caseId, status:'executed'|'error'|'skipped', kept: Pick<Finding,'file'|'start_line'|'end_line'>[], droppedCount}`;
       - `scoreCase(case, run) → {caseId, outcome, passed, classifications[], missed, got}` scores one case against **its own zone only**; T7 calls it right after each case (AC-55);
       - `scoreRun(cases, runs) → { perCase, metrics: {recall, precision, citation_accuracy, invalid_citations, unlabeled}, passed, total }`, built on `scoreCase`.
       - No imports except `type` imports.
    3. Write `snapshot.test.ts`, then `snapshot.ts`:
       - `datasetVersion(cases:{id, updatedAt}[])`: sha256 of `id:updatedAtISO` joined in id-sorted order. The same set in any order gives the same hash; one `updated_at` change gives a different hash.
       - `promptHash(text)` and `skillHash(body)`, short-able.
       - `buildConfigSnapshot(agent, enabledSkills[])` → `EvalAgentConfigSnapshot` + in-memory skill bodies. A changed skill body gives a changed hash at the same agent version.
       - `extractFragment(diff: UnifiedDiff, file)`:
         - returns `{text}`, or throws a typed reason `'diff_unavailable'` (no file or no hunks; binary or renamed) or `'fragment_too_large'` (> 60,000 chars; never truncate);
         - uses `sliceDiff` from `@devdigest/reviewer-core`.
       - `rangeInFragment(fragmentDiff: UnifiedDiff, file, start, end)` → `'ok' | 'invalid_range'` for start < 1, end < start, or no intersection with the hunk new-lines. Reuse `groundFindings` with a synthetic finding (Rec2).
       - `defaultCaseName(category, file, start)`.
  - **Module/Type:** server / backend (domain) · **Skills:** typescript-expert, onion-architecture, zod
  - **Owned paths:** `server/src/modules/evals/{scoring.ts,scoring.test.ts,snapshot.ts,snapshot.test.ts}`
  - **Depends-on:** none (local types only; no contract import needed) · **Risk:** medium
  - **Known gotchas:**
    - match uses the exact path string, inclusive on both ends;
    - several findings on one zone each count;
    - a finding outside its own case's zone is `unlabeled` (D-4: never matched across cases);
    - ratios with denominator 0 → `null`, never 0.
  - **Acceptance:**
    - `cd server && pnpm typecheck && pnpm exec vitest run src/modules/evals/scoring.test.ts src/modules/evals/snapshot.test.ts` green;
    - flipping `≤` to `<` in the overlap check turns the boundary case red.

### Phase 2 — Server infra + client data (Wave 2, parallel)

- [x] **T4 shared prep + finding read model [AC-10 server side]** → AC-10 → `server/test/reviews-helpers.test.ts` › *findingRowToDto carries eval_case_id* + the existing reviews tests stay green.
  - **AC-IDs:** AC-10 (server)
  - **Action:**
    1. Move `loadDiff` and `diffFromPrFiles` to `server/src/modules/_shared/diff-loader.ts`, and also re-export `parseUnifiedDiff` from there. `reviews/diff-loader.ts` becomes re-exports only (Rec1).
    2. Move `taskLine` and `formatSkillForPrompt` to `server/src/modules/_shared/review-prompt.ts`, re-exported from `reviews/helpers.ts`. Callers are unchanged.
    3. Change `findingRowToDto(row, evalCaseId: string | null = null)` to emit `eval_case_id`.
    4. `reviewsForPull` (`reviews/repository*`) left-joins `eval_cases` on `source_finding_id` and passes the id through.
    5. `actOnFinding` (`reviews/findings.ts`) does the same lookup, so accept/dismiss responses keep the state.
  - **Module/Type:** server / backend · **Skills:** onion-architecture, drizzle-orm-patterns
  - **Owned paths:**
    - `server/src/modules/_shared/{diff-loader.ts,review-prompt.ts}`
    - `server/src/modules/reviews/{diff-loader.ts,helpers.ts,findings.ts,repository.ts,service.ts}`, `server/src/modules/reviews/repository/review.repo.ts`
    - `server/test/reviews-helpers.test.ts`
  - **Depends-on:** T1, T2 · **Risk:** medium (touches the live review path)
  - **Known gotchas:**
    - `ReviewRepository` wrapper and repo-fn signatures must match (server/INSIGHTS `completeAgentRun` note);
    - do not change `run-executor.ts` behaviour; its imports keep working through the re-exports.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green. `reviews.it.test.ts` is still green when Docker is available.

- [x] **T5 eval repository + mappers [AC-9, AC-30, AC-54, AC-55, AC-56 — store side]** → AC-30, AC-56 → `server/src/modules/evals/mappers.test.ts` (stale `running` > 16 min → presented `failed/interrupted` and the input row is unchanged; ≤ 16 min stays `running`; a latest `skipped/case_cap` result maps to case status `skipped`, not never-run); AC-9, AC-54, AC-55 → `evals.it.test.ts` (T8).
  - **AC-IDs:** AC-9, AC-30, AC-54, AC-55, AC-56
  - **Action:**
    - `repository.ts` exports an `EvalStore` interface plus `EvalRepository(db)` implementing it. Cases:
      - `insertCase` uses `onConflictDoNothing({target: sourceFindingId})` and returns `{row, created}` (re-select on conflict);
      - `getCase(ws, id)` inner-joins `agents` on `owner_id` (owner_kind `agent`), so the orphaned case of a deleted agent returns `undefined` → 404 (AC-54); `getCaseBySourceFinding` uses the same join;
      - `listCases(ws, agentId)`, joined with the latest result row per case (by run `ran_at`, then `position`), including rows of a still-running run and `skipped` rows (AC-55, AC-56);
      - `confirmedCasesForRun(ws, agentId)` returns **all** confirmed cases ordered by `createdAt`; the executor splits at 50 (AC-56). Plus `countConfirmed`;
      - `updateCase` (sets `updatedAt = now()`), `deleteCase`.
    - Runs and results:
      - `insertRun`;
      - `insertResult(runId, row)`: one row, committed immediately; no transaction spans the run (AC-55);
      - `insertSkippedResults(runId, rows[])`: one multi-row insert of `outcome 'skipped'` rows with `error_reason` = the cap reason (AC-56, AC-27);
      - `finishRun(runId, {status, statusReason, metrics, passed, total, tokensIn, tokensOut, costUsd, durationMs, finishedAt})`: run-level fields only, written once at the end (AC-55);
      - `failRun(runId, reason)` for the executor's `.catch`; it never deletes result rows;
      - `activeRun(agentId, staleAfterMs)`;
      - `listRuns(ws, agentId)`; `getRun(ws, id)` + results ordered by `position` (mid-run it returns the rows written so far, AC-55); `recentRuns(ws, limit)` inner-joined with the agent name (AC-54);
      - `agentSummaries(ws)`.
    - Every read is filtered by `workspace_id`.
    - `mappers.ts`: row → `EvalCaseRecord`, `EvalSuiteRun` (with stale derivation A8 and an injected `now`), `EvalCaseResult`.
  - **Module/Type:** server / backend (infra) · **Skills:** drizzle-orm-patterns, postgresql-table-design, onion-architecture
  - **Owned paths:** `server/src/modules/evals/{repository.ts,mappers.ts,mappers.test.ts}`
  - **Depends-on:** T1, T2 · **Risk:** medium
  - **Known gotchas:**
    - `onConflictDoNothing` returns `[]` on conflict, so re-select;
    - jsonb columns need `$type<…>()`;
    - `recentRuns` must not join cases (dataset isolation is per run);
    - on agent delete, runs and their results go through the T1 FK cascades (`eval_runs.agent_id` → `eval_run_results.run_id`); no app-side cleanup (AC-54).
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run src/modules/evals/mappers.test.ts` green.

- [x] **T10 client data layer + shared eval UI + i18n [AC-36 UI, AC-38, AC-39, AC-48]** → `client/src/components/eval/eval.utils.test.ts`, `client/src/components/eval/MetricCards.test.tsx`.
  - **AC-IDs:** AC-36 (UI n/a), AC-38, AC-39, AC-48
  - **Action:**
    - `client/src/lib/hooks/evals.ts`, exported from `hooks/index.ts`:
      - queries and mutations:
        - `useEvalCasePreview(findingId, enabled)`;
        - `useCreateEvalCase(prId)`, which invalidates `["reviews", prId]`;
        - `useEvalCases(agentId)`, `useUpdateEvalCase`, `useDeleteEvalCase`;
        - `useStartEvalRun(agentId)`;
        - `useEvalRuns(agentId)`, `useEvalRun(runId)`, `useRecentEvalRuns(20)`, `useEvalAgents()`;
      - `refetchInterval: 2000` while any run is `running` (AC-19 polling); when the run finishes, invalidate the cases and runs queries;
      - keys: `["eval-cases", agentId]`, `["eval-runs", agentId]`, `["eval-run", runId]`, `["eval-recent"]`, `["eval-agents"]`.
    - `src/components/eval/`:
      - `eval.utils.ts`:
        - `fmtPct(null) → "n/a"`;
        - `delta(newer, older)` in points, `null` if either side is n/a or the dataset versions differ;
        - `shortHash`, `promptVersionLabel(agent_version, prompt_version)` → `v7 · a1b2c3d`;
        - `fmtCost` (`Intl.NumberFormat('en-US', …)`, null → "—");
        - `previousComparable(runs, run)` per A4.
      - `MetricCards.tsx` (AC-37/38 visuals):
        - Recall, Precision, Citation accuracy (with the label "grounding pass rate") and Traces passed;
        - invalid citations and unlabeled counts;
        - ▲/▼ plus "up"/"down" text, and a "dataset changed" note.
      - `RunMeta.tsx` (AC-39): model · prompt version · short dataset version · cost.
      - `index.ts`.
    - Add **all** new eval keys needed by T11–T13 to `client/messages/en/eval.json`, under new sub-objects `caseFromFinding`, `cases`, `run`, `compare`, `dashboard.*` additions and `metrics`. Reuse the existing keys.
  - **Module/Type:** client / ui · **Skills:** frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/lib/hooks/{evals.ts,index.ts}`, `client/src/components/eval/**`, `client/messages/en/eval.json`
  - **Depends-on:** T2 · **Risk:** medium (the i18n file is owned here only; T11–T13 consume keys and never add them, and report any missing key back)
  - **Known gotchas:**
    - `import type` only;
    - `toLocaleString` without `"en-US"` is flaky;
    - a missing key renders raw.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run eval.utils MetricCards` green;
    - tests:
      - `fmtPct(null) === "n/a"`;
      - the same dataset shows ▲ with "up" text;
      - a different dataset shows no delta and the "dataset changed" note;
      - n/a on one side shows no delta.

### Phase 3 — Services + UI features (Wave 3, parallel)

- [x] **T6 case service [AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-49, AC-54]** → `server/test/eval-case-service.test.ts`.
  - **AC-IDs:** AC-2..AC-9, AC-11..AC-16, AC-49, AC-54
  - **Action:** `EvalCaseService(container, store: EvalStore = new EvalRepository(container.db))`.
    - **`preview(ws, findingId)`, read-only:**
      - load `findingContext` via `container.reviewRepo`; missing or foreign workspace → 404 `finding_not_found`;
      - no decision → 422 `finding_undecided`; `review.agentId == null` → 422 `finding_has_no_agent`;
      - `loadDiff` (`_shared/diff-loader.js`) → `extractFragment` → 422 `diff_unavailable` or `fragment_too_large`;
      - PR meta comes from the pull + repo rows; the description is the stored body, which the engine truncates later;
      - expectation: accepted → `must_find`, dismissed → `must_not_flag`;
      - default name via `defaultCaseName`.
    - **`create(ws, findingId, body)`:**
      - an existing case → `{case, created:false}` with no other work;
      - otherwise re-run the preview, apply `name`/`start_line`/`end_line`/`notes` overrides, and `rangeInFragment` → 422 `invalid_range`;
      - insert with `status` = `confirmed` for `must_find` and `draft` for `must_not_flag`;
      - `expected_output` = `{severity, category, title, file, start_line, end_line}` for `must_find`, `[]` for `must_not_flag`.
    - **`get(ws, caseId)`**: 404 `case_not_found`, also for a case of a deleted agent (AC-54). **`list(ws, agentId)`**: agent guard → 404 `agent_not_found`.
    - **`update(ws, caseId, body)`**: 404 `case_not_found`; A6 rules; re-validate the range against the stored fragment; set `updatedAt`.
    - **`delete`**: results keep their `case_snapshot` and get `case_id` null through the FK.
  - **Module/Type:** server / backend (application) · **Skills:** onion-architecture, security, zod
  - **Owned paths:** `server/src/modules/evals/case-service.ts`, `server/test/eval-case-service.test.ts`
  - **Depends-on:** T2, T3, T4, T5 · **Risk:** medium
  - **Known gotchas:**
    - hermetic setup: a fake container cast (`reviewRepo.findingContext/getRepo/getPrFiles`, `git: new MockGitClient(...)`, `agentsRepo.getById`) plus an in-memory `EvalStore`;
    - no LLM is touched: assert `MockLLMProvider.calls.length === 0`;
    - error messages must not echo raw diff content.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run test/eval-case-service.test.ts` green. Named tests:
    - `test_preview_persists_nothing`;
    - `test_accepted_creates_must_find_confirmed`;
    - `test_dismissed_creates_must_not_flag_draft`;
    - `test_undecided_422`;
    - `test_no_agent_422`;
    - `test_diff_unavailable_422` (no hunk and binary);
    - `test_fragment_too_large_422_no_truncation`;
    - `test_idempotent_created_false`;
    - `test_invalid_range_422` (`0–3`, `10–5`, outside hunks);
    - `test_snapshot_immutable_after_pr_change`;
    - `test_confirm_draft_bumps_updated_at`;
    - `test_patch_ignores_input_diff`;
    - `test_foreign_workspace_404`;
    - `test_case_of_deleted_agent_404` (AC-54): the store still holds the case but the agent is gone → `get`/`update`/`delete` return 404 `case_not_found`, and `list` returns 404 `agent_not_found`.

- [x] **T7 run service + executor [AC-17, AC-18, AC-19, AC-20, AC-21, AC-22, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-49, AC-55, AC-56]** → `server/test/eval-run-executor.test.ts`, `server/test/eval-run-snapshot.test.ts`.
  - **AC-IDs:** AC-17..AC-32, AC-49, AC-55, AC-56
  - **Action:**
    - **`EvalRunService.start(ws, agentId)`.** The pre-check order is fixed, and **no model call and no run row** may happen on any refusal:
      1. agent guard → 404 `agent_not_found`;
      2. `activeRun` (non-stale) → 409 `eval_run_in_progress`;
      3. `countConfirmed == 0` → 422 `no_confirmed_cases`;
      4. `await container.llm(agent.provider)` throws `ConfigError` → 422 `provider_not_configured`.
    - Then snapshot:
      - all confirmed cases by `createdAt`, deep-copied; `toRun` = the first 50, `overCap` = the rest (AC-56);
      - `buildConfigSnapshot` with enabled linked skills in order, via `container.agentsRepo.linkedSkills`;
      - `datasetVersion`.
    - `insertRun(status 'running')`, then `void executor.execute(...).catch(markFailed)`, then return `{run_id, status:'running', done}`. The `done` promise is internal, for tests.
    - **`RunExecutor.execute(snapshot, llm, deps={now, limits, logger, store})`.**
      0. If `overCap` is non-empty, persist those cases first with `store.insertSkippedResults` (`outcome 'skipped'`, `error_reason 'case_cap'`, positions 51 and up), so the UI shows "skipped", never "never run" (AC-56).
      For each case of `toRun`, sequentially:
      1. check the caps first: elapsed > `runTimeMs` (15 min) or cumulative known cost > `costCapUsd` (2.00) → persist the remaining `toRun` cases via `insertSkippedResults` with `error_reason` = `time_cap` or `cost_cap`, and stop;
      2. parse `case.input_diff` (`_shared/diff-loader.js` `parseUnifiedDiff`);
      3. `Promise.race(reviewPullRequest({...}), timeout(caseTimeoutMs = 120_000))`, with:
         - `systemPrompt`, `model`, `strategy`, `skills` from the snapshot;
         - `diff` = the parsed fragment;
         - `prDescription` = meta.description, when present;
         - `task` = `taskLine` built from the stored meta (D-7);
         - `sessionId` = `eval:<runId>:<index>`, with **no** case name;
         - `llm`;
         - **never** `memory`, `specs`, `callers`, `intent` or `repoMap` (AC-20);
      4. a timeout → `error/timeout`; a throw → `error/<safe reason>`;
      5. **immediately, before the next case:** `scoreCase(case, run)` against the case's own zone only (D-4) → outcome, passed, classifications, missed, got. Then `await store.insertResult(runId, {position, case_id, case_snapshot, outcome, passed, error_reason, findings + classification, missed, dropped, tokens, cost, duration})` (AC-55). Keep the per-case data in memory for the totals.
    - After the loop, write the run-level fields only (AC-55):
      - `scoreRun` over the in-memory per-case data (incl. skipped) → metrics and passed/total. These agree with the per-case outcomes already written;
      - `finishRun` status and reason:
        - `failed` + `all_errored` when every executed case errored;
        - else `partial` + `time_cap`/`cost_cap` when a run cap hit (it wins over `case_cap` because it happened later);
        - else `partial` + `case_cap` when `overCap` was non-empty;
        - else `completed`.
    - A crash or restart mid-run leaves the run `running` with the rows written so far. After 16 min, reads present it as `failed/interrupted` (A8) and still list those rows. The `.catch` of `execute` calls `store.failRun(runId, 'interrupted')` and deletes nothing.
    - **One** `logger.info({agent_calls, scoring_llm_calls: 0, cases_total, cases_executed, cases_errored, cases_skipped, tokens_in, tokens_out, cost_usd, duration_ms}, 'eval run finished')`.
    - Writes no `reviews`/`findings`/`agent_runs`/`run_traces` rows and does not call `markReviewed`.
    - Read API: `listRuns`, `getRun` (404 `run_not_found`), `recentRuns(limit ≤ 50)`, `agentSummaries`.
  - **Module/Type:** server / backend (application) · **Skills:** onion-architecture, fastify-best-practices, security, typescript-expert
  - **Owned paths:** `server/src/modules/evals/{run-service.ts,run-executor.ts}`, `server/test/eval-run-executor.test.ts`, `server/test/eval-run-snapshot.test.ts`
  - **Depends-on:** T2, T3, T4, T5 · **Risk:** high (background execution, caps, cost)
  - **Known gotchas:**
    - `MockLLMProvider` returns one fixed `structured` payload. For per-case findings or a slow or failing case, write a small fake `LLMProvider` in the test that implements `completeStructured` with a scripted queue;
    - `RunLogger` is message-first. Here use the pino-shaped `{info(obj, msg)}` logger passed from the route (`req.log`), as BriefService does;
    - the timed-out call keeps running (A9);
    - errors stored in results must not include provider payloads or keys.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run test/eval-run-executor.test.ts test/eval-run-snapshot.test.ts` green. Named tests:
    - `test_provider_not_configured_0_calls` (AC-17);
    - `test_no_confirmed_cases_422_no_run` (AC-18);
    - `test_start_returns_running_then_completes` (AC-19);
    - `test_messages_exclude_hidden_expectation` (AC-20): the captured `messages` contain neither the case name nor the notes, nor `must_find`/`must_not_flag`, nor the case id, and have no `Memory`/`Project context`/`Callers`/`Intent` section;
    - `test_offhunk_finding_dropped_with_reason` (AC-21);
    - `test_config_snapshot_fields_and_skill_hash` (AC-24);
    - `test_one_call_per_case_sequential` (AC-25): `llm.calls.length === cases`, and the log has `agent_calls === cases_total` and `scoring_llm_calls: 0`;
    - `test_case_timeout_error` (AC-26, `caseTimeoutMs: 20`);
    - `test_time_cap_partial` and `test_cost_cap_partial` (AC-27, fake `now` / cost 1.1 per call);
    - `test_409_while_running` (AC-28);
    - `test_one_error_completed_all_error_failed` (AC-29);
    - `test_stale_running_allows_new_run` (AC-30);
    - `test_run_detail_all_fields` (AC-31);
    - `test_finish_log_entry` (AC-32);
    - `test_foreign_agent_404` (AC-49).
    - `test_result_row_written_before_next_case` (AC-55): on its 2nd call the scripted fake LLM reads the in-memory store → exactly 1 result row exists for the run, and the run row is still `running` with null metrics;
    - `test_crash_midrun_keeps_written_results` (AC-55): the 3rd `insertResult` throws (simulated crash) → 2 result rows remain, `failRun('interrupted')` is called, nothing is deleted; a stale read through the mapper shows `failed/interrupted` with 2 results;
    - `test_case_cap_52_cases_partial` (AC-56): 52 confirmed cases → `llm.calls.length === 50`, 2 rows `skipped/case_cap` at positions 51–52, run `partial/case_cap`, and the recall denominator includes skipped `must_find` cases;
    - `test_time_cap_skipped_rows_persisted` (AC-27, AC-55): cases skipped by a cap are persisted as `skipped/time_cap` rows.
    - `eval-run-snapshot.test.ts` › `run uses the case snapshot taken at start` (AC-22): the fake LLM's first call mutates the in-memory store (case range edited, another case deleted, a new case confirmed), and the run still scores with the original range and set.

- [x] **T11 FindingCard "Turn into eval case" + preview modal [AC-1, AC-2, AC-4, AC-10]** → `FindingCard.test.tsx` (extended), `EvalCasePreviewModal.test.tsx`.
  - **AC-IDs:** AC-1, AC-2, AC-4 (label), AC-10
  - **Action:**
    - In the action row, after Dismiss, add a **Turn into eval case** button (`kind="ghost" size="sm"`).
      - It is disabled, with a tooltip/`title` from `eval.caseFromFinding.decisionRequired`, when there is neither `accepted_at` nor `dismissed_at`.
      - When `f.eval_case_id` is set, it is replaced by the static state "Eval case created" (with an icon and text).
    - Clicking opens `EvalCasePreviewModal` (shared `Modal`, with Escape handled there). It shows:
      - fetched via `useEvalCasePreview` (enabled only while open): name (editable), expectation, file, start–end (editable numbers), severity, category, source PR;
      - the fragment in a `<pre>` (text only) and the PR meta.
    - Save calls `useCreateEvalCase`. Its label is `save` for accepted and **"Save as draft"** for dismissed.
    - 422 codes are mapped to messages (`finding_undecided`, `diff_unavailable`, `fragment_too_large`, `invalid_range`). Pending state shows `disabled` + `aria-busy`.
    - Closing without saving makes no POST.
  - **Module/Type:** client / ui · **Skills:** react-best-practices, frontend-architecture, next-best-practices, react-testing-library, security
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` (incl. a new `EvalCasePreviewModal.tsx`, `EvalCasePreviewModal.test.tsx`)
  - **Depends-on:** T10 (live check after T8) · **Risk:** medium
  - **Known gotchas:**
    - FindingCard needs the `prId` for invalidation. If it is not already a prop, take it from the existing card context. Do not edit FindingsPanel; if a prop is unavoidable, report it to the main session;
    - the `borderColor` shorthand warning (client/INSIGHTS);
    - `import type` only.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run FindingCard EvalCasePreviewModal` green. Tests:
      - enabled with a decision; disabled with the tooltip without one;
      - "Eval case created" when `eval_case_id` is set;
      - preview opens, closes, and makes no create call;
      - the dismissed finding shows "Save as draft";
    - live: on a PR page, accept a finding → Turn into eval case → Save → reload → "Eval case created" persists.

- [x] **T12 AgentEditor Evals tab [AC-13, AC-14, AC-15, AC-16, AC-19, AC-37, AC-38, AC-39, AC-56]** → `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalsTab.test.tsx`.
  - **AC-IDs:** AC-13, AC-14, AC-15, AC-16, AC-19, AC-37, AC-38, AC-39, AC-56 (UI)
  - **Action:**
    - Register the tab:
      - add `{key:"evals", labelKey:"editor.tabs.evals", icon:…}` to `TABS`;
      - add `"evals"` to `VALID_TABS` in `agents/[id]/page.tsx`;
      - render `<EvalsTab agentId>` in `AgentEditor.tsx`;
      - add the `editor.tabs.evals` key to `agents.json` (A7).
    - `EvalsTab`, top block:
      - an EVAL METRICS block for the latest finished run: `MetricCards` with deltas against `previousComparable`, and `RunMeta`;
      - a "View full dashboard →" link to `/eval/<agentId>`;
      - a **Run all evals** button (`useStartEvalRun`), `disabled` + `aria-busy` while a run is `running`, which polls.
    - `EvalsTab`, cases list:
      - each row shows a status icon plus text (✓ pass / ✗ fail / · never run / skipped / draft; `skipped` comes from a latest `skipped` result such as `case_cap`, AC-56), name, expectation, `file:start–end`, the "expected N finding(s), got M" caption (A5), and `SEVERITY · category` or `empty []`;
      - an `X / Y passing` badge over confirmed cases;
      - row actions: Confirm (drafts), Edit, Delete (with a confirm dialog).
    - `EvalCaseModal` handles view and edit: name, notes, start/end and, for a draft, expectation. The fragment and meta are read-only. A 422 `invalid_range` is shown inline.
  - **Module/Type:** client / ui · **Skills:** frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - **Owned paths:**
    - `client/src/app/agents/[id]/page.tsx`
    - `client/src/app/agents/[id]/_components/AgentEditor/{constants.ts,AgentEditor.tsx,AgentEditor.test.tsx}`
    - `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/**`
    - `client/messages/en/agents.json`
  - **Depends-on:** T10 · **Risk:** medium
  - **Known gotchas:**
    - status and deltas are never shown by colour alone;
    - keep each component under ~200 lines (split CaseRow and EvalCaseModal);
    - the existing AgentEditor tests must stay green.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run EvalsTab AgentEditor` green. Tests:
      - a fixture with pass, fail, never-run, skipped (`case_cap`) and draft rows renders each icon with text, caption and tag; the skipped row reads "skipped", not "never run"; badge `2 / 4 passing`;
      - Confirm calls PATCH `{status:'confirmed'}`;
      - Delete asks for confirmation first;
      - Run is disabled and `aria-busy` while running;
      - metric cards show n/a and the delta rules;
    - live: `/agents/<id>?tab=evals` loads (no 500), Run all evals → polling → metrics appear.

- [x] **T13 Eval Dashboard + run detail + Compare + nav [AC-39, AC-40, AC-41, AC-42, AC-43, AC-44, AC-45, AC-46, AC-47]** → `client/src/app/eval/_components/**/*.test.tsx`, `prompt-diff.test.ts`, `client/src/vendor/ui/nav.test.ts`.
  - **AC-IDs:** AC-39..AC-47
  - **Action:**
    - **Nav:** add `{key:"eval", label:"Eval Dashboard", icon:<existing IconName>, href:"/eval"}` to SKILLS LAB in `nav.ts`, after Skills so the Agents and Skills order is unchanged (A7). `activeKeyFor` already maps `/eval`.
    - **`app/eval/page.tsx` → `EvalDashboard`:**
      - an agents list from `useEvalAgents`: name, model, latest run (prompt version, date, `passed/total`), and its R/P/C;
      - a "Recent eval runs · all agents" table from `useRecentEvalRuns(20)`: agent, time, prompt version, dataset version, R/P/C, pass, cost.
    - **`app/eval/[agentId]/page.tsx` → `AgentEvalView`:**
      - "N runs on the M-case gold set";
      - `MetricCards` with deltas;
      - a regression banner (AC-44) for each ratio metric lower than `previousComparable`, e.g. "Precision dipped 2 pts on v7 vs v6";
      - a **Run eval** button;
      - a Recent runs list with labelled checkboxes. **Compare** is enabled only when exactly two runs are selected.
    - `RunDetailModal` (AC-40) opens when a run row is clicked. Per case it shows outcome text, expected vs got, matched / missed / false-positive / unlabeled findings, grounding-dropped findings with reasons, duration and cost.
    - `CompareModal` (AC-41..43):
      - loads both runs with `useEvalRun`, orders them older → newer, and shows values and deltas for recall, precision, citation, traces passed and cost;
      - SYSTEM PROMPT DIFF: a line-level LCS in `prompt-diff.ts` (pure, no new dependency). Each line gets a `+`/`−` prefix plus colour; identical prompts show "System prompt unchanged";
      - lists model, strategy and skill changes;
      - when the dataset versions differ, shows a prominent `role="alert"` warning.
    - No view plots runs as a time series (charts are a non-goal).
  - **Module/Type:** client / ui · **Skills:** frontend-architecture, react-best-practices, next-best-practices, react-testing-library, security
  - **Owned paths:** `client/src/app/eval/**`, `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/nav.test.ts`
  - **Depends-on:** T10 · **Risk:** medium-high (largest UI task)
  - **Known gotchas:**
    - prompt text renders inside `<pre>`/text nodes, never as Markdown or HTML;
    - `useSearchParams` needs a Suspense boundary if used;
    - pages are `"use client"` like `agents/[id]/page.tsx`, wrapped in `AppShell`;
    - `import type` only.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run nav EvalDashboard AgentEvalView CompareModal prompt-diff RunDetailModal` green. Tests:
      - the nav has the Eval Dashboard item after Skills, with the order intact, and `activeKeyFor('/eval/x') === 'eval'`;
      - a two-agent fixture renders both agents and the recent-runs table with the four meta fields;
      - Compare is disabled with 1 or 3 selected and opens with 2;
      - prompts differing by one line give exactly one `+` and one `−` line;
      - identical prompts give "System prompt unchanged";
      - different dataset versions show the warning;
      - a precision drop shows the banner text;
      - the run detail renders a pass, fail, error and skipped (`case_cap`) case with the dropped reasons and the skip reason; a `running` run shows the results written so far (AC-55);
    - live: the sidebar item opens `/eval`; the agent page Compare works; no 500.

### Phase 4 — Routes (Wave 4)

- [x] **T8 routes + registration + integration tests [AC-3, AC-4, AC-5, AC-9, AC-11, AC-14, AC-16, AC-19, AC-28, AC-30, AC-31, AC-49, AC-50, AC-54, AC-55, AC-56]** → `server/test/evals.it.test.ts`, `server/test/eval-migrations.it.test.ts`.
  - **AC-IDs:** AC-3, AC-4, AC-5, AC-9, AC-11, AC-14, AC-16, AC-19, AC-28, AC-30, AC-31, AC-49, AC-50, AC-54, AC-55, AC-56
  - **Action:**
    - Write `server/src/modules/evals/routes.ts` with each route declaring `params`/`body`/`querystring`/`response` from the shared contracts. Handlers: `getContext` → one service call.
      - `GET /findings/:id/eval-case/preview` → `EvalCasePreview`.
      - `POST /findings/:id/eval-case` → 201 or 200 `CreateEvalCaseResponse`, using `reply.code(created?201:200)`.
      - `GET /agents/:id/eval-cases` → `EvalCaseList`.
      - `GET /eval-cases/:id` → `EvalCaseRecord`; 404 `case_not_found` (new: needed for the AC-54 observable).
      - `PATCH /eval-cases/:id` → `EvalCaseRecord`.
      - `DELETE /eval-cases/:id` → `EvalOk`.
      - `POST /agents/:id/eval-runs` → 202 `StartEvalRunResponse`.
      - `GET /agents/:id/eval-runs` → `EvalRunList`.
      - `GET /eval-runs/:id` → `EvalSuiteRunDetail`.
      - `GET /eval-runs?limit=20` (`z.coerce.number().int().min(1).max(50).default(20)`) → `EvalRunList`.
      - `GET /eval-agents` → `EvalAgentSummaryList` (A2).
    - Register `evals` in `server/src/modules/index.ts`.
    - `evals.it.test.ts` uses testcontainers, following the `blast.it.test.ts` pattern (`dockerAvailable()` → `describe.skip`) with a `MockLLMProvider` / fake-LLM override. It seeds a repo, PR, `pr_files` patch, agent, review and findings (one accepted, one dismissed, one undecided).
    - `eval-migrations.it.test.ts` is a **minimal** check for verify:l06 #5: migrations apply (the `eval_run_results` table and the new `eval_cases` columns exist) and `GET /agents/<seeded>/eval-cases` → 200 and `GET /eval-runs/<random uuid>` → 404 `run_not_found`. It skips without Docker.
  - **Module/Type:** server / backend (presentation) · **Skills:** fastify-best-practices, security, zod, drizzle-orm-patterns
  - **Owned paths:** `server/src/modules/evals/routes.ts`, `server/src/modules/index.ts`, `server/test/evals.it.test.ts`, `server/test/eval-migrations.it.test.ts`
  - **Depends-on:** T6, T7 · **Risk:** medium
  - **Known gotchas:**
    - the response schema serialization fails closed (500 `internal_error`), so mappers must emit exact contract shapes;
    - `.it.test` files can flake under parallel load (server/INSIGHTS), so run them alone if needed;
    - the global rate limit is off under `NODE_ENV=test`.
  - **Acceptance:**
    - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green (incl. `routes-smoke.test.ts`);
    - `pnpm exec vitest run test/evals.it.test.ts test/eval-migrations.it.test.ts` green with Docker, skipped (not failed) without it. Named tests:
      - `test_accepted_201_must_find_confirmed` (AC-3);
      - `test_dismissed_draft_then_confirm` (AC-4, AC-14);
      - `test_undecided_422_no_row` (AC-5);
      - `test_idempotent_200_created_false_and_raw_duplicate_rejected` (AC-9);
      - `test_case_unchanged_after_pr_and_finding_update` (AC-11);
      - `test_delete_case_keeps_run_result_snapshot` (AC-16);
      - `test_start_202_then_poll_completed_no_product_rows` (AC-19, AC-31);
      - `test_second_start_409` (AC-28);
      - `test_stale_running_reads_failed_interrupted` (AC-30): GET shows `failed/interrupted` while the stored row still says `running`;
      - `test_progressive_results_visible_during_run` (AC-55): the scripted LLM blocks on case 2 of 3 (deferred promise) → `GET /eval-runs/:id` returns `running` with exactly 1 result; after release → 3 results, `completed`;
      - `test_interrupted_run_keeps_written_results` (AC-55): seed a `running` run with `ran_at` 17 min ago and 2 result rows → GET shows `failed/interrupted` with both results;
      - `test_case_cap_rows_listed_as_skipped` (AC-56): a run with `skipped/case_cap` rows → the run detail lists them, and `GET /agents/:id/eval-cases` reports latest outcome `skipped` for those cases;
      - `test_agent_delete_cascades_runs_cases_404` (AC-54): `DELETE /agents/:id` → its `eval_runs` and `eval_run_results` rows are gone while its `eval_cases` rows remain; `GET /eval-cases/:id` → 404 `case_not_found`, `GET /agents/:id/eval-cases` → 404 `agent_not_found`;
      - `test_foreign_ids_404_codes` (AC-49);
      - `test_pulls_reviews_carry_eval_case_id` (AC-10 end to end);
    - live: `curl -s :3001/eval-agents` returns 200 JSON.

### Phase 5 — Gate (Wave 5)

- [x] **T9 `verify:l06` [AC-51]** → AC-51 → `cd server && pnpm verify:l06`.
  - **AC-IDs:** AC-51
  - **Action:** add this script to `server/package.json`:
    `"verify:l06": "tsc --noEmit -p tsconfig.json && vitest run src/modules/evals/scoring.test.ts test/eval-run-snapshot.test.ts test/eval-contracts-parity.test.ts test/eval-migrations.it.test.ts"`
    It covers the AC-51 items as follows:
    - (1) the scoring table and (2) the mandatory zero-LLM test, both in `scoring.test.ts`;
    - (3) snapshot isolation;
    - (4) eval-schema parity;
    - (5) the optional migration + routes it test, which skips without Docker.
    The script has **no** spec-file check, **no** `eval:quality` and **no** client typecheck. The main session adds a short note to the PR description describing what it checks.
  - **Module/Type:** server / config · **Skills:** typescript-expert
  - **Owned paths:** `server/package.json`
  - **Depends-on:** T2, T3, T7, T8 · **Risk:** low
  - **Known gotchas:**
    - `tsconfig.json` includes only `src/**`, so `scoring.test.ts` is typechecked and `test/` files are not; that is expected;
    - none of the listed files may import a real provider.
  - **Acceptance:**
    - `cd server && pnpm verify:l06` exits 0 in under 60 s with Docker stopped (the it test is reported as skipped);
    - temporarily changing the precision formula makes it exit non-zero (verify once, then revert);
    - `grep -c "eval:quality\|specs/\|client" server/package.json` finds no match inside the `verify:l06` line.

### Phase 6 — Final verification (Wave 6)

- [x] **T14 final verification + manual delivery [AC-52, AC-53, all]** → the command list below, plus the manual checks.
  - **AC-IDs:** AC-52, AC-53 (manual), regression gate for all
  - **Action:** run in order and report the output:
    1. `cd server && pnpm verify:l06`
    2. `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
    3. `cd server && pnpm exec vitest run '**/*.it.test.ts'` (Docker up; run `evals.it` alone if `reviews.it` flakes)
    4. `cd client && pnpm typecheck && pnpm test`
    5. Stop `pnpm dev`, run `cd client && pnpm build`, then restart dev.
    6. reviewer-core was not touched, so run `cd reviewer-core && npm run typecheck && npm test` only as a sanity check. Skipping it is acceptable; report which.
    7. Live:
       - `/repos/<id>/pulls/<n>`: Turn into eval case → Save → reload;
       - `/agents/<id>?tab=evals`: confirm a draft, Run all evals, metrics appear;
       - `/eval` and `/eval/<agentId>`: Compare two runs.
       - No 500s anywhere.
    8. Manual (user, per spec "Out of scope: seeding"):
       - AC-52: at least 8 confirmed cases, with ≥ 5 `must_find` and ≥ 3 `must_not_flag` (Evals tab badge and list);
       - AC-53: baseline, improved and broken prompt runs on one `dataset_version`, with Compare screenshots v1→v2 and v1→v3 showing a metric delta.
  - **Module/Type:** all / verification · **Skills:** typescript-expert
  - **Owned paths:** none (read-only; fixes go back to the owning task)
  - **Depends-on:** T9, T11, T12, T13 · **Risk:** low
  - **Acceptance:** every command is green, the live checks pass, and the user confirms AC-52 and AC-53.


### Phase 7 — Amendment 2 (AC-57..AC-78, D-8..D-14)

Builds on the shipped T1–T14 code, extending it rather than re-planning: `server/src/modules/evals/*`, `client/src/components/eval/*`, `client/src/app/eval/*`, `contracts/eval-suite.ts`.

```mermaid
flowchart LR
  subgraph W7[Wave 7]
    T15[T15 schema 0015 ⛳checkpoint]
    T16[T16 contracts + skill_eval feature model]
    T17[T17 pure domain + executeCase]
  end
  subgraph W8[Wave 8]
    T18[T18 repository + mappers]
    T22[T22 client data + Case Editor + dry-run UI kit]
  end
  subgraph W9[Wave 9]
    T19[T19 run side: single-case + skill arms]
    T20[T20 case side: manual cases + dry-run]
    T23[T23 agent UI: preview Run case, per-case Run, New case]
    T24[T24 skill Evals tab + dashboard Skills + single-case label]
  end
  T15-->T18
  T16-->T18 & T22
  T17-->T19 & T20
  T18-->T19 & T20
  T22-->T23 & T24
  T19-->T21[T21 routes + it tests]
  T20-->T21
  T21-->T25[T25 verify:l06 ext + final verification]
  T23 & T24-->T25
```
The new waves:
- **W7:** {T15, T16, T17};
- **W8:** {T18, T22};
- **W9:** {T19, T20, T23, T24};
- **W10:** T21;
- **W11:** T25.

The client tasks T23 and T24 build against the contracts with mocked hooks, and their live checks run after T21.

| Task | Wave | Depends-on | ACs | Proving test(s) |
|---|---|---|---|---|
| T15 schema + migration 0015 | 7 | none (T1 done) | 62, 67, 71, 73, 76 (DB side) | `eval-migrations.it.test.ts` (extended) |
| T16 contracts + `skill_eval` | 7 | none | 50, 72 (setting) | `eval-contracts-parity.test.ts` (extended) |
| T17 pure domain + `executeCase` | 7 | none | 23, 57, 66, 69, 72, 73 | `snapshot.test.ts`, `scoring.test.ts`, `execute-case.test.ts` |
| T18 repository + mappers | 8 | T15, T16 | 13, 46, 62, 64, 76, 77 | `mappers.test.ts` (extended) |
| T22 client data + shared Case Editor / dry-run kit | 8 | T16 | 48, 60, 64 (utils), 65, 66 (UI), 78 | `CaseEditorModal.test.tsx`, `DryRunResult.test.tsx`, `eval.utils.test.ts` |
| T19 run side | 9 | T17, T18 | 62, 63, 64, 71, 72, 73, 75 | `eval-run-executor.test.ts` (extended), `eval-skill-run.test.ts` |
| T20 case side | 9 | T17, T18 | 57, 58, 59, 66, 67, 68, 69, 76 | `eval-case-service.test.ts` (extended), `eval-dry-run.test.ts` |
| T23 agent UI | 9 | T22 | 57, 60, 62, 63, 64, 65, 78 | `EvalCasePreviewModal.test.tsx`, `EvalsTab.test.tsx` (extended) |
| T24 skill tab + dashboard | 9 | T22 | 62 (label), 64, 70, 74, 77, 78 | `SkillEvalsTab.test.tsx`, `SkillCompareModal.test.tsx`, `EvalDashboard.test.tsx`, `AgentEvalView.test.tsx` |
| T21 routes + it tests | 10 | T19, T20 | 57–63, 67, 68, 71, 72, 75, 76, 77 | `evals-a2.it.test.ts` + live curl (AC-61) |
| T25 verify:l06 ext + final | 11 | T21, T23, T24 | 51 (ext), all | `pnpm verify:l06` + full gates + live checks |

- [ ] **T15 schema + migration 0015 [AC-62, AC-67, AC-71, AC-73, AC-76]** → `server/test/eval-migrations.it.test.ts` › *amendment-2 columns exist*, `evals-a2.it.test.ts` › `test_skill_delete_cascades_runs_cases_404`.
  - **AC-IDs:** AC-62, AC-67, AC-71, AC-73, AC-76 (DB side)
  - **Action:** edit `server/src/db/schema/eval.ts` additively. Every new NOT NULL column has a default that is correct for existing rows.
    - `evalCases`: `origin` text enum `finding|manual`, NOT NULL, default `'finding'`. The `owner_kind` `skill` value already exists.
    - `evalRuns`:
      - `ownerKind` text enum `agent|skill`, NOT NULL, default `'agent'`;
      - `skillId` uuid FK `skills.id` ON DELETE CASCADE, nullable (AC-76);
      - `scope` text enum `all|single_case`, NOT NULL, default `'all'` (AC-62);
      - `skillConfig` jsonb (AC-72), `controlMetrics` jsonb, `deltaMetrics` jsonb, `armStats` jsonb (`{control:{passed,total,tokens_in,tokens_out,cost_usd}, treatment:{…}}`, AC-73);
      - index `(skill_id, ran_at)`.
    - `evalRunResults`: `arm` text enum `agent|control|treatment`, NOT NULL, default `'agent'` (AC-71).
    - Run `cd server && pnpm db:generate` → exactly one `0015_*.sql` + meta. A rename prompt means **stop**.
    - **⛳ CHECKPOINT:** report `git diff server/src/db/schema/eval.ts` + the full `0015_*.sql` to the main session; `pnpm db:migrate` runs only after the user approves.
  - **Module/Type:** server / backend (infra) · **Skills:** drizzle-orm-patterns, postgresql-table-design, onion-architecture
  - **Owned paths:**
    - `server/src/db/schema/eval.ts`
    - `server/src/db/migrations/0015_*.sql`, `server/src/db/migrations/meta/*` (generated only)
    - `server/test/eval-migrations.it.test.ts`
  - **Depends-on:** none · **Risk:** high (migration; DB possibly shared with the main checkout)
  - **Known gotchas:**
    - no `DROP`/`RENAME` anywhere;
    - the `agent_id` FK cascade (T1) stays; skill runs have `agent_id` null;
    - FK columns need explicit indexes.
  - **Acceptance:**
    - `cd server && pnpm typecheck` green;
    - the SQL is only `ADD COLUMN` / `CREATE INDEX` / `ADD CONSTRAINT`;
    - after approval, `pnpm db:migrate` exits 0;
    - `pnpm exec vitest run test/eval-migrations.it.test.ts` is green with Docker, skipped without it. It asserts `eval_runs.scope`, `eval_runs.skill_id`, `eval_run_results.arm` and `eval_cases.origin` exist.

- [ ] **T16 contracts + `skill_eval` feature model [AC-50, AC-72]** → `server/test/eval-contracts-parity.test.ts` (extended).
  - **AC-IDs:** AC-50 (parity for every new shape), AC-72 (setting)
  - **Action:**
    1. In **both** `contracts/eval-suite.ts` copies, byte-identical:
       - enums `EvalCaseOrigin` (`finding|manual`), `EvalRunScope` (`all|single_case`), `EvalArm` (`agent|control|treatment`);
       - `EvalManualMeta` (B3);
       - `EvalCaseRecord` gains `origin`, and `input_meta` becomes `z.union([EvalPrMeta, EvalManualMeta]).nullable()`;
       - `EvalArmStats {metrics, passed, total, tokens_in, tokens_out, cost_usd|null}`;
       - `EvalSkillConfigSnapshot {baseline_prompt_hash, baseline_prompt, provider, model, skill:{name, version, content_hash, body}}`;
       - `EvalSuiteRun` gains `owner_kind`, `skill_id|null`, `skill_name|null`, `scope`, `skill_config|null` and `arms: {control: EvalArmStats, treatment: EvalArmStats, delta: EvalMetricsDelta}|null`. Add `EvalMetricsDelta {recall|null, precision|null, citation_accuracy|null}` in points. `agent_id` and `agent_config` become nullable for skill runs;
       - `EvalCaseResult` gains `arm`;
       - `StartEvalRunBody {case_id?: z.string().uuid()}`;
       - `ManualEvalCaseBody {name, input_diff: z.string().min(1).max(200_000), expectation, start_line, end_line, severity?, category?, notes?, pr_title?, pr_description?}`. The 200k cap only bounds the payload; the 60k rule is `fragment_too_large` in the service (AC-66);
       - `FindingDryRunBody {name?, start_line?, end_line?}`;
       - `EvalDryRunResult {outcome, passed, expected, got, findings:{finding, classification}[], dropped:{finding, reason}[], tokens_in, tokens_out, cost_usd|null, duration_ms, model, calls: z.literal(1)}`;
       - `UpdateEvalCaseBody` gains `input_diff?` (manual cases only, enforced by the service; ignored for finding-derived cases, AC-68);
       - `EvalSkillSummary {skill_id, name, cases_total, confirmed_total, runs_total, latest_run|null}` + `EvalSkillSummaryList`.
    2. In **both** `contracts/platform.ts` copies: add `'skill_eval'` to `FeatureModelId`, plus a `FEATURE_MODELS` entry `{id:'skill_eval', label:'Skill evals · baseline', description:'Baseline reviewer for skill evals (control vs treatment).', defaultProvider:'openrouter', defaultModel:'deepseek/deepseek-v4-flash'}` (D-10). Mirror the entry in `client/src/lib/feature-models.ts`.
    3. Parity test:
       - the existing block-by-block comparison automatically covers every `eval-suite.ts` export;
       - add `FeatureModelId` and `FEATURE_MODELS` blocks of `platform.ts`;
       - add an assertion that `client/src/lib/feature-models.ts` contains `id: "skill_eval"` with the same default model;
       - update the old case *UpdateEvalCaseBody strips input_diff* → it now **keeps** `input_diff` and still strips `source_finding_id`/`owner_id`;
       - new parse cases: `StartEvalRunBody` accepts `{}` and `{case_id}`; `EvalCaseRecord` accepts `input_meta: null`.
  - **Module/Type:** server+client / core · **Skills:** zod, typescript-expert
  - **Owned paths:**
    - `server/src/vendor/shared/contracts/{eval-suite.ts,platform.ts}`, `client/src/vendor/shared/contracts/{eval-suite.ts,platform.ts}`
    - `client/src/lib/feature-models.ts`
    - `server/test/eval-contracts-parity.test.ts`
  - **Depends-on:** none · **Risk:** medium (**explicit callout:** edits the existing `platform.ts` contract additively; `EvalSuiteRun.agent_id`/`agent_config` become nullable, so client readers must narrow)
  - **Known gotchas:**
    - curly-quote swaps in `platform.ts` (server/INSIGHTS, TS1127): check `git diff`;
    - `FeatureModelId` is used as a `z.record` key: verify `settings-models.it.test.ts` and the Settings Models page still pass;
    - the client copy has `Provider` without `openrouter`, so compare the server `platform.ts` blocks only by name, and expect `FEATURE_MODELS` to differ only where it already differs;
    - client fixtures typed `EvalSuiteRun` may need the new fields: T22 fixes `eval.fixtures.ts`.
  - **Acceptance:**
    - `cmp` of the two `eval-suite.ts` copies succeeds;
    - `cd server && pnpm typecheck && pnpm exec vitest run test/eval-contracts-parity.test.ts test/shared-contracts-sync.test.ts` green;
    - `cd client && pnpm typecheck` — only errors in files owned by T22/T23/T24 are allowed, and those tasks fix them. Report them.

- [ ] **T17 pure domain + `executeCase`, test-first [AC-23, AC-57, AC-66, AC-69, AC-72, AC-73]** → `server/src/modules/evals/{scoring,snapshot,execute-case}.test.ts`.
  - **AC-IDs:** AC-23 (single-case `dataset_version`), AC-57 (one-call execution core), AC-66, AC-69, AC-72, AC-73
  - **Action, tests first:**
    - **`scoring.ts`:** `deltaMetrics(treatment, control)` → points per ratio, `null` when either side is n/a.
      Table tests: `test_delta_treatment_minus_control`, `test_delta_null_when_either_na`, `test_delta_zero_when_equal`. `scoreRun`/`scoreCase` are unchanged.
    - **`snapshot.ts`:**
      - `parseManualDiff(text)` → `{diff, file}`, or throws a typed `'invalid_diff'` (not exactly one file, or no hunk with new-side lines: two-file, deletion-only, garbage) or `'fragment_too_large'` (> 60,000 chars, never truncated). Takes an injected `parse` function so the domain does not import the adapter; T20 passes `parseUnifiedDiff`;
      - `BASELINE_SYSTEM_PROMPT` (built-in constant generic review prompt);
      - `buildSkillConfigSnapshot(skill, featureModel)` → `EvalSkillConfigSnapshot` (baseline hash + text, provider, model, skill name/version/content hash/body).
      - Tests: `test_parse_manual_diff_rejects_two_files_deletion_only_garbage`, `test_parse_manual_diff_60001_too_large`, `test_dataset_version_single_case_equals_one_element_set` (AC-23 for AC-62), `test_skill_snapshot_fields`.
    - **New `case-input.ts`** (pure): `buildCaseInput(caseRow)` → `{task, prDescription?}`, mapping the stored diff and meta to engine input parts.
      - PR meta → `taskLine` (D-7), as today;
      - manual meta → neutral framing (B3), never a PR number or author;
      - no name, notes, expectation or id are ever included (AC-20).
      - Tests: `test_manual_no_meta_neutral_task_no_description` (AC-69), `test_manual_title_only_no_number_author`, `test_pr_meta_uses_task_line`.
    - **New `execute-case.ts`:** `executeCase({systemPrompt, model, strategy, skills?, diff, task, prDescription?, sessionId}, llm, timeoutMs)` → `{status:'executed'|'error', reason, kept, dropped, tokensIn, tokensOut, costUsd, durationMs}`. Lift the existing `withTimeout` + `reviewPullRequest` + `errorReason` code out of `run-executor.ts` unchanged.
      - Tests with a scripted fake LLM: `test_execute_case_one_call`, `test_execute_case_timeout_reason`, `test_execute_case_model_error_reason`.
  - **Module/Type:** server / backend (domain) · **Skills:** typescript-expert, onion-architecture
  - **Owned paths:** `server/src/modules/evals/{scoring.ts,scoring.test.ts,snapshot.ts,snapshot.test.ts,case-input.ts,case-input.test.ts,execute-case.ts,execute-case.test.ts}`
  - **Depends-on:** none · **Risk:** medium
  - **Known gotchas:**
    - `run-executor.ts` belongs to T19, so do **not** edit it here. T19 switches it to `executeCase`;
    - keep `scoreRun.length === 2` (the existing zero-LLM test).
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run src/modules/evals/scoring.test.ts src/modules/evals/snapshot.test.ts src/modules/evals/case-input.test.ts src/modules/evals/execute-case.test.ts` green.

- [ ] **T18 repository + mappers [AC-13, AC-46, AC-62, AC-64, AC-76, AC-77]** → `server/src/modules/evals/mappers.test.ts` (extended); store behaviour → `evals-a2.it.test.ts` (T21).
  - **AC-IDs:** AC-13, AC-46, AC-62, AC-64, AC-76, AC-77
  - **Action:**
    - **Generalise the owner.** Introduce `Owner = {kind:'agent'|'skill', id}`. `listCases`, `countConfirmed`, `confirmedCasesForRun`, `activeRun`, `insertRunIfIdle` and `listRuns` take `Owner` and filter by `owner_kind` (and by `agent_id` or `skill_id` for runs). Keep thin agent wrappers if that keeps T8's tests unchanged.
    - **`getCase`** joins the agent **or** skill by `owner_kind` and returns `undefined` when the owner is gone (AC-76, B2). Add `getConfirmedCaseOfOwner(ws, owner, caseId)` for per-case Run.
    - **`insertManualCase(values)`**: `origin 'manual'`, `status 'confirmed'`, `source_finding_id null` (AC-67).
    - **`updateCase`** accepts `inputDiff`, `file` and `inputMeta` (the service gates on origin).
    - **`listCases`**: the latest result per case comes from the latest run of **any scope** (AC-13 changed). For skill owners it uses the `treatment` arm row (B1).
    - **`agentSummaries`**: `latest_run` = the latest **`scope='all'`** run (AC-46, AC-64). `recentRuns` returns `owner_kind='agent'` runs only (B6).
    - **`skillSummaries(ws)`** (AC-77): skills with cases, plus counts and the latest full skill run.
    - **`getRun`** joins the skill name for skill runs, and `insertResult` accepts `arm`.
    - **`mappers.ts`**:
      - `toSuiteRun` emits `owner_kind`, `scope`, `skill_id/name`, `skill_config`, and `arms` (from `controlMetrics`/`deltaMetrics`/`armStats` plus the treatment headline columns, B8);
      - `toCaseResult` emits `arm`;
      - `toCaseRecord` emits `origin` and the meta union;
      - new `toSkillSummary`.
  - **Module/Type:** server / backend (infra) · **Skills:** drizzle-orm-patterns, onion-architecture
  - **Owned paths:** `server/src/modules/evals/{repository.ts,mappers.ts,mappers.test.ts}`
  - **Depends-on:** T15, T16 · **Risk:** medium (touches the shipped T5 code; the existing tests must stay green)
  - **Known gotchas:**
    - `insertRunIfIdle` keeps its transaction semantics (commit `8f16b73`) for both owner kinds;
    - workspace scoping on every query;
    - the `EvalStore` interface changes, so the in-memory stores in the existing tests (owned by T19/T20) must follow. Keep method names stable and add parameters with defaults where possible.
  - **Acceptance:**
    - `cd server && pnpm typecheck && pnpm exec vitest run src/modules/evals/mappers.test.ts` green. New tests:
      - `test_skill_run_maps_arms_and_delta`;
      - `test_single_case_scope_mapped`;
      - `test_manual_case_origin_and_null_meta`;
    - the existing T5/T8 tests are still green once T19/T20/T21 land (checked in T25).

- [ ] **T22 client data layer + shared Case Editor + dry-run kit + i18n [AC-48, AC-60, AC-64, AC-65, AC-66, AC-78]** → `client/src/components/eval/{CaseEditorModal,DryRunResult,CallCountHint}.test.tsx`, `eval.utils.test.ts` (extended).
  - **AC-IDs:** AC-48, AC-60, AC-64 (utils), AC-65, AC-66 (UI), AC-78 (hint + cost components)
  - **Action:**
    - **Hooks** in `lib/hooks/evals.ts`:
      - dry-run mutations: `useFindingDryRun(findingId)`, `useAgentDryRun(agentId)`, `useSkillDryRun(skillId)`. They never invalidate anything, because a dry-run persists nothing;
      - `useCreateManualCase(owner)`;
      - `useStartEvalRun(agentId)` accepts `{case_id?}`;
      - `useSkillEvalCases`, `useStartSkillRun`, `useSkillEvalRuns`, `useEvalSkills`;
      - polling is the same as the agent runs.
    - **Utils** in `eval.utils.ts`:
      - `fullSuiteRuns(runs)` (scope `all`);
      - `previousComparable` and the latest headline run consider full-suite runs only (AC-64);
      - `callCount(action, n)` → N / 1 / 2N / 1 (AC-78);
      - `isOutdated(lastRunInputs, currentInputs)` for the "outdated — inputs changed" marker (AC-60).
    - **Components** in `components/eval/`:
      - `CaseEditorModal` (AC-65, AC-60): required fields name, pasted diff, expectation, start_line, end_line; optional fields severity, category, notes, PR title, PR description; the file is derived from the diff client-side, read-only and display-only (the server re-derives it). Buttons in order **Cancel · Run case · Save**; during a dry-run Run case and Save are `disabled`+`aria-busy`; after an edit the result shows "outdated — inputs changed"; server 422 codes are mapped to messages (`invalid_diff`, `fragment_too_large`, `invalid_range`). It takes `owner` and `onDryRun`/`onSave` props, so agent and skill tabs reuse it;
      - `DryRunResult` (AC-57 view): pass/fail, expected N / got M, kept findings with classification, dropped findings with reasons, tokens, cost ("—" for null), duration;
      - `CallCountHint` ("{n} model calls").
    - **Move** `prompt-diff.ts` + its test from `app/eval/_components/` to `components/eval/` (second consumer: the skill body diff) and update the `CompareModal.tsx` import.
    - Fix `eval.fixtures.ts` for the T16 shape changes.
    - **i18n:** add **all** new keys for T23/T24 to `eval.json` (`caseEditor.*` reuse plus `dryRun.*`, `skillEvals.*`, `runCase`, `callCount`, `singleCase`, `outdated`).
  - **Module/Type:** client / ui · **Skills:** frontend-architecture, react-best-practices, next-best-practices, react-testing-library, security
  - **Owned paths:**
    - `client/src/lib/hooks/evals.ts`
    - `client/src/components/eval/**`
    - `client/messages/en/eval.json`
    - `client/src/app/eval/_components/{prompt-diff.ts,prompt-diff.test.ts,CompareModal.tsx}` (move + import only)
  - **Depends-on:** T16 · **Risk:** medium
  - **Known gotchas:**
    - `import type` only;
    - the pasted diff and model output render as text (`<pre>`), never Markdown/HTML;
    - client-side file derivation is display-only;
    - a missing i18n key renders raw.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run CaseEditorModal DryRunResult CallCountHint eval.utils prompt-diff CompareModal` green. Named tests:
      - `test_editor_fields_and_file_from_diff`;
      - `test_buttons_order_cancel_runcase_save`;
      - `test_pending_disables_runcase_and_save`;
      - `test_outdated_after_edit`;
      - `test_invalid_diff_message`;
      - `test_dry_run_result_fields_cost_dash`;
      - `test_full_suite_only_baseline` (a newer single-case run leaves the headline and delta on the previous full run);
      - `test_call_count_hint_values`.

- [ ] **T19 run side: per-case Run + skill runs (control vs treatment) [AC-62, AC-63, AC-64, AC-71, AC-72, AC-73, AC-75]** → `server/test/eval-run-executor.test.ts` (extended), `server/test/eval-skill-run.test.ts`.
  - **AC-IDs:** AC-62, AC-63, AC-64, AC-71, AC-72, AC-73, AC-75
  - **Action:**
    - **`EvalRunService.start(ws, agentId, {case_id?})`.** Pre-checks run in this order:
      1. `agent_not_found`;
      2. if `case_id` is set: `getConfirmedCaseOfOwner` → not found or not this agent's → 404 `case_not_found`; draft → 422 `case_not_confirmed`;
      3. 409 `eval_run_in_progress`;
      4. `no_confirmed_cases`;
      5. `provider_not_configured`.
      The snapshot is `[that case]` with `scope 'single_case'`, or the full set with `scope 'all'`. `datasetVersion` covers the snapshot cases (AC-62).
    - **`EvalRunService.startSkill(ws, skillId)`.** Pre-checks:
      1. `container.skillsRepo.getById` → 404 `skill_not_found`;
      2. 409;
      3. `no_confirmed_cases`;
      4. resolve `skill_eval` with `resolveFeatureModel(container, ws, 'skill_eval')` and `container.llm(provider)`. A `ConfigError` → 422 `provider_not_configured`.
      Then `buildSkillConfigSnapshot`, and `insertRunIfIdle({ownerKind:'skill', skillId, scope:'all', skillConfig, model})`.
    - **`RunExecutor`** is generalised to `arms: {arm, systemPrompt, model, strategy, skillPrompts}[]`.
      - An agent run has one arm, `agent`. A skill run has `control` (baseline, no skills) and `treatment` (baseline + `formatSkillForPrompt(skill)` only), with strategy `single-pass`.
      - Per case, the arms run sequentially. Each arm calls `executeCase` (T17) with `buildCaseInput` (T17), then `scoreCase`, then `insertResult({arm, …})` immediately (AC-55).
      - The caps are checked before **every** call, and the US$2.00 total covers both arms (AC-75).
      - Over-cap and cap-skipped cases are written as `skipped` rows for each arm.
      - At the end, `scoreRun` runs per arm. Agent runs finish as today. Skill runs write the treatment arm into the headline columns, plus `controlMetrics`, `deltaMetrics = deltaMetrics(t, c)` and `armStats` (AC-73).
      - The `all_errored` rule uses the executed arm-case pairs.
      - The log has `agent_calls` = the number of calls made (= 2 × executed for skill runs, AC-75).
    - `listSkillRuns`, `skillSummaries` read API.
  - **Module/Type:** server / backend (application) · **Skills:** onion-architecture, typescript-expert, security
  - **Owned paths:** `server/src/modules/evals/{run-service.ts,run-executor.ts}`, `server/test/eval-run-executor.test.ts`, `server/test/eval-run-snapshot.test.ts`, `server/test/eval-skill-run.test.ts`
  - **Depends-on:** T17, T18 · **Risk:** high (generalising shipped executor)
  - **Known gotchas:**
    - all existing executor tests must stay green and unchanged in meaning (agent run = 1 arm, call count = cases);
    - the `skill_eval` model is resolved once per run (D-10);
    - `resolveFeatureModel` lives in `settings/feature-models.js`; the brief module imports it the same way;
    - the control messages must contain no `## Skills` section.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run test/eval-run-executor.test.ts test/eval-run-snapshot.test.ts test/eval-skill-run.test.ts` green. Named tests:
    - `test_single_case_run_scope_and_dataset_version` (AC-62);
    - `test_single_case_draft_422_case_not_confirmed` and `test_single_case_foreign_case_404` (incl. a skill case id) and `test_single_case_409_while_running` (AC-63);
    - `test_skill_run_two_calls_per_case_control_has_no_skill` (AC-71: treatment messages contain exactly this skill body);
    - `test_skill_run_snapshot_fields_and_feature_model` (AC-72: changing the `skill_eval` choice changes `model`);
    - `test_skill_run_arms_metrics_and_delta` (AC-73);
    - `test_skill_run_cost_cap_covers_both_arms`, `test_skill_run_log_agent_calls_2x`, `test_skill_run_409_and_no_confirmed_422` (AC-75).

- [ ] **T20 case side: manual cases + dry-run [AC-57, AC-58, AC-59, AC-66, AC-67, AC-68, AC-69, AC-76]** → `server/test/eval-case-service.test.ts` (extended), `server/test/eval-dry-run.test.ts`.
  - **AC-IDs:** AC-57, AC-58, AC-59, AC-66, AC-67, AC-68, AC-69, AC-76
  - **Action:**
    - **`EvalCaseService.createManual(ws, owner, body)`:**
      1. owner guard → `agent_not_found` / `skill_not_found`;
      2. `parseManualDiff(body.input_diff, parseUnifiedDiff)` → 422 `invalid_diff` | `fragment_too_large`;
      3. `rangeInFragment` → 422 `invalid_range`;
      4. `insertManualCase` with `input_meta = {title, description}` or `null` (AC-67).
    - **`list(ws, owner)`** and **`get`** follow B2: a skill-owned case of a deleted skill → 404 `case_not_found`.
    - **`update`**: a manual case accepts `input_diff`, which is re-parsed, the file re-derived, the range re-validated, and `updatedAt` bumped. For a finding-derived case `input_diff` is ignored (AC-68).
    - **New `dry-run-service.ts`** `EvalDryRunService`:
      - **`dryRunFinding(ws, findingId, body)`** reuses the preview validation path (`finding_undecided` / `finding_has_no_agent` / `diff_unavailable` / `fragment_too_large` / `invalid_range`). Its owner is the producing agent;
      - **`dryRunAgent(ws, agentId, manualBody)`** and **`dryRunSkill(ws, skillId, manualBody)`**: for a skill the treatment arm only (D-12), with the baseline from `skill_eval`;
      - **Common:** all validation runs **before** `container.llm(...)` (`provider_not_configured`). Then exactly **one** `executeCase` (with the AC-20 inputs via `buildCaseInput` on the unsaved values), then `scoreCase`. It returns `EvalDryRunResult`;
      - **Errors:** an error reason `timeout` → `AppError('eval_timeout', …, 504)`; any other error → `AppError('llm_failed', …, 502)`, with no provider payload in the message;
      - **Never** calls any store write method (AC-58).
  - **Module/Type:** server / backend (application) · **Skills:** onion-architecture, security, zod
  - **Owned paths:** `server/src/modules/evals/{case-service.ts,dry-run-service.ts}`, `server/test/eval-case-service.test.ts`, `server/test/eval-dry-run.test.ts`
  - **Depends-on:** T17, T18 · **Risk:** medium
  - **Known gotchas:**
    - the dry-run uses the **same** in-memory store spy as the tests; assert zero calls to `insert*`/`update*`/`delete*`/`finishRun`;
    - the finding preview path must stay unchanged (T6 tests green);
    - mass assignment: `owner`, `origin`, `status` and `source_finding_id` never come from the body.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run test/eval-case-service.test.ts test/eval-dry-run.test.ts` green. Named tests:
    - `test_dry_run_one_call_result_fields` (AC-57, agent + finding);
    - `test_skill_dry_run_treatment_only_one_call` (AC-57, D-12);
    - `test_dry_run_messages_exclude_hidden_expectation` (AC-57/AC-20);
    - `test_dry_run_persists_nothing` (AC-58: store write spies = 0, before/after snapshot equal);
    - `test_dry_run_validation_codes_zero_calls` (AC-59: every code, mock LLM calls 0);
    - `test_dry_run_502_llm_failed`, `test_dry_run_504_eval_timeout` (AC-59);
    - `test_manual_invalid_diff_cases` and `test_manual_60001_too_large` and `test_manual_off_hunk_invalid_range` (AC-66);
    - `test_manual_must_not_flag_confirmed_origin_manual` (AC-67, agent + skill owner);
    - `test_patch_manual_diff_rederives_file_bumps_updated_at`, `test_patch_finding_case_diff_unchanged` (AC-68);
    - `test_manual_no_meta_neutral_framing` (AC-69, captured messages);
    - `test_skill_case_of_deleted_skill_404` (AC-76).

- [ ] **T23 agent-side UI: Run case in the preview, per-case Run, New eval case [AC-57, AC-60, AC-62, AC-63, AC-64, AC-65, AC-78]** → `EvalCasePreviewModal.test.tsx` (extended), `EvalsTab.test.tsx` (extended).
  - **AC-IDs:** AC-57 (UI), AC-60, AC-62 (row update), AC-63 (disabled), AC-64 (Evals tab headline), AC-65 (agent tab), AC-78
  - **Action:**
    - **`EvalCasePreviewModal`** footer becomes **Cancel · Run case (1 call hint) · Save / Save as draft**. Run case calls `useFindingDryRun` with the current name and range, then renders `DryRunResult` and the outdated marker after edits. Pending → both disabled + `aria-busy`.
    - **`EvalsTab`:**
      - a per-row **Run** button: confirmed cases only, disabled with a tooltip for drafts, hint "1 call". It calls `useStartEvalRun({case_id})`, and the row status/caption update through polling;
      - **Run all evals** shows a hint of N calls;
      - **New eval case** opens `CaseEditorModal` for owner `{kind:'agent', id}`;
      - the EVAL METRICS block uses `fullSuiteRuns` (AC-64);
      - `EvalCaseModal` lets a manual case edit its diff (AC-68 UI); a finding-derived case shows the diff read-only.
  - **Module/Type:** client / ui · **Skills:** react-best-practices, frontend-architecture, next-best-practices, react-testing-library
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**`, `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/**`
  - **Depends-on:** T22 (live check after T21) · **Risk:** medium
  - **Known gotchas:**
    - `import type` only;
    - do not add i18n keys; report missing keys to the main session (T22 owns `eval.json`);
    - keep components under ~200 lines (split the row actions if needed).
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run EvalCasePreviewModal FindingCard EvalsTab AgentEditor` green. Named tests:
      - `test_preview_buttons_order_and_dry_run_result`;
      - `test_preview_dry_run_pending_disables`;
      - `test_row_run_confirmed_posts_case_id`;
      - `test_row_run_disabled_for_draft`;
      - `test_metrics_ignore_newer_single_case_run`;
      - `test_new_case_opens_editor_agent_owner`;
      - `test_call_count_hints_run_all_and_row`;
    - live: on a PR finding, preview → Run case → result shown → Save; Evals tab row Run → status updates; New eval case → paste diff → Run case → Save.

- [ ] **T24 skill Evals tab + skill Compare + dashboard Skills section + single-case label [AC-62, AC-64, AC-70, AC-74, AC-77, AC-78]** → `client/src/app/skills/[id]/_components/SkillEditor/_components/EvalsTab/{SkillEvalsTab,SkillCompareModal}.test.tsx`, `client/src/app/eval/_components/{EvalDashboard,AgentEvalView,RunDetailModal}.test.tsx` (extended).
  - **AC-IDs:** AC-62 (history label), AC-64 (dashboard), AC-70, AC-74, AC-77, AC-78
  - **Action:**
    - **Skill tab registration:** add `{key:"evals", label:"Evals", icon:<existing>}` to `SkillEditor.tsx` `TABS` (B4), and `"evals"` to `VALID_TABS` in `skills/[id]/page.tsx`.
    - **`SkillEvalsTab`:**
      - the case list reuses the AC-13 row layout from the treatment arm (B1), with confirm/edit/delete;
      - **New eval case** → `CaseEditorModal` with owner skill; its Run case is the treatment-only dry-run with a "1 call" hint;
      - **Run skill evals** shows a "2N calls" hint;
      - the latest run shows control, treatment and Δ for recall, precision and citation, plus traces passed for both arms and the cost;
      - run history is listed.
    - **`SkillCompareModal`** (AC-74): older → newer values for both arms and Δ; a skill body diff via `components/eval/prompt-diff`; baseline prompt or model changes; and the AC-43 warning when dataset versions differ.
    - **Dashboard (`app/eval`):**
      - `EvalDashboard` gets a **Skills** section from `useEvalSkills`: name, case count, run count, latest treatment R/P/C and Δ vs control (AC-77);
      - `AgentEvalView` headline cards and the regression banner use full-suite runs only (AC-64);
      - the runs table labels `single_case` runs "single case" (AC-62);
      - "Run eval" shows an N-calls hint;
      - `RunDetailModal` renders `arm` rows for skill runs and the cost per result (AC-78).
  - **Module/Type:** client / ui · **Skills:** frontend-architecture, react-best-practices, next-best-practices, react-testing-library, security
  - **Owned paths:**
    - `client/src/app/skills/[id]/page.tsx`
    - `client/src/app/skills/[id]/_components/SkillEditor/SkillEditor.tsx`, `client/src/app/skills/[id]/_components/SkillEditor/_components/EvalsTab/**`
    - `client/src/app/eval/**` (except the files T22 touched, which are done by then)
  - **Depends-on:** T22 · **Risk:** medium-high (largest UI task)
  - **Known gotchas:**
    - skill body text renders as text only;
    - skill and agent runs are never mixed in one list or series (D-14);
    - `import type` only;
    - report missing i18n keys instead of editing `eval.json`.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run SkillEvalsTab SkillCompareModal EvalDashboard AgentEvalView RunDetailModal` green. Named tests:
      - `test_skill_tab_present_cases_actions`;
      - `test_skill_run_view_arms_delta_cost`;
      - `test_skill_compare_body_diff_one_line`;
      - `test_skill_compare_dataset_warning`;
      - `test_dashboard_skills_section`;
      - `test_agent_view_headline_full_suite_only`;
      - `test_banner_ignores_single_case`;
      - `test_runs_table_single_case_label`;
      - `test_run_skill_evals_hint_2n`;
    - live: `/skills/<id>?tab=evals` → New case → Run skill evals → arms + Δ; `/eval` shows the Skills section; no 500.

- [ ] **T21 routes + integration tests [AC-57, AC-58, AC-59, AC-60, AC-61, AC-62, AC-63, AC-67, AC-68, AC-71, AC-72, AC-75, AC-76, AC-77]** → `server/test/evals-a2.it.test.ts` + a live curl check for AC-61.
  - **AC-IDs:** AC-57..AC-63, AC-67, AC-68, AC-71, AC-72, AC-75, AC-76, AC-77
  - **Action:** in `evals/routes.ts`, each route has zod schemas from the contracts:
    - `POST /findings/:id/eval-case/dry-run` (`FindingDryRunBody` → `EvalDryRunResult`);
    - `POST /agents/:id/eval-cases` (`ManualEvalCaseBody` → 201 `EvalCaseRecord`);
    - `POST /agents/:id/eval-cases/dry-run`;
    - `POST /skills/:id/eval-cases`;
    - `POST /skills/:id/eval-cases/dry-run`;
    - `GET /skills/:id/eval-cases`;
    - `POST /skills/:id/eval-runs` → 202;
    - `GET /skills/:id/eval-runs`;
    - `GET /eval-skills`;
    - `POST /agents/:id/eval-runs` gets the optional body `StartEvalRunBody`;
    - `PATCH /eval-cases/:id` accepts `input_diff`.
    - The three dry-run routes get `config.rateLimit {max:10, timeWindow:'1 minute', keyGenerator: workspaceId, errorResponseBuilder → AppError('rate_limited', …, 429)}` (B5).
    - `evals-a2.it.test.ts` (testcontainers, skips without Docker; scripted fake LLM via overrides):
      - `test_dry_run_one_call_and_row_counts_unchanged` (AC-57, AC-58);
      - `test_dry_run_codes_zero_calls` (AC-59);
      - `test_single_case_run_202_one_result_scope_label` (AC-62);
      - `test_single_case_draft_422_foreign_404_running_409` (AC-63);
      - `test_manual_case_create_confirmed_both_kinds` (AC-67);
      - `test_patch_manual_diff_new_dataset_version_next_run` (AC-68);
      - `test_skill_run_2_calls_per_case_arms_persisted` (AC-71, AC-73);
      - `test_skill_run_model_follows_skill_eval_setting` (AC-72);
      - `test_skill_run_partial_case_cap_and_409` (AC-75);
      - `test_agent_routes_exclude_skill_cases_and_vice_versa`, `test_skill_delete_cascades_runs_cases_404` (AC-76);
      - `test_eval_skills_summary` (AC-77).
  - **Module/Type:** server / backend (presentation) · **Skills:** fastify-best-practices, security, zod
  - **Owned paths:** `server/src/modules/evals/routes.ts`, `server/test/evals-a2.it.test.ts`
  - **Depends-on:** T19, T20 · **Risk:** medium
  - **Known gotchas:**
    - rate limiting is off under `NODE_ENV=test`, so AC-61 is checked live;
    - response schemas fail closed, so mappers must match exactly;
    - `.it` files may flake under parallel load; run them alone.
  - **Acceptance:**
    - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green;
    - `pnpm exec vitest run test/evals-a2.it.test.ts test/evals.it.test.ts` green with Docker;
    - live: `for i in $(seq 11); do curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' :3001/findings/<id>/eval-case/dry-run; done` ends in `429` with body code `rate_limited`, and the LLM is not called for the 11th request (AC-61).

- [ ] **T25 verify:l06 extension + final verification [AC-51 (ext), AC-60, AC-78, all]** → `cd server && pnpm verify:l06` + the full gate list.
  - **AC-IDs:** AC-51 (still green; extended with fast no-LLM tests), regression gate for AC-1..AC-78
  - **Action:**
    1. Extend `verify:l06` with only `src/modules/evals/snapshot.test.ts` (single-case `dataset_version`, `parseManualDiff`). The control/treatment Δ table is already inside `scoring.test.ts`. No real model and no Docker requirement are added.
    2. Run:
       - `cd server && pnpm verify:l06`;
       - `pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`;
       - `pnpm exec vitest run '**/*.it.test.ts'`;
       - `cd client && pnpm typecheck && pnpm test`;
       - stop dev → `pnpm build` → restart dev;
       - reviewer-core is untouched (sanity check only).
    3. Live (with the Settings → Models `skill_eval` row visible):
       - AC-57/60: preview Run case;
       - AC-62/63: per-case Run;
       - AC-65..68: Case Editor on the agent and skill tabs;
       - AC-70..74: skill run + Compare;
       - AC-77: dashboard Skills section;
       - AC-78: call-count hints and costs;
       - AC-61: the curl loop from T21.
  - **Module/Type:** server config + verification · **Skills:** typescript-expert
  - **Owned paths:** `server/package.json`
  - **Depends-on:** T21, T23, T24 · **Risk:** low
  - **Acceptance:**
    - `pnpm verify:l06` exits 0 in under 60 s without Docker;
    - breaking `deltaMetrics` turns it red (verify once, then revert);
    - all gates are green; the live checks pass.

## Testing strategy
- **Mandatory (addendum §B.1):**
  - the scoring table and the zero-LLM scoring test (T3);
  - snapshot isolation (T7);
  - eval-schema parity (T2);
  - the optional migration + routes it test (T8).
  - All of them run in `verify:l06` (T9).
- **Case creation (both types, draft → confirm, idempotency):** hermetic in `eval-case-service.test.ts` (T6) and DB-backed in `evals.it.test.ts` (T8). Kept out of `verify:l06` for speed.
- **Server:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`; integration: `pnpm exec vitest run '**/*.it.test.ts'` (Docker).
- **Client:** `cd client && pnpm typecheck && pnpm test`; `pnpm build` only with dev stopped. Each UI task also opens its page in the running app.
- **reviewer-core:** untouched. Its tests are optional sanity checks only.

## Risks & mitigations
- **The migration hits a DB shared with the main checkout** → the T1 checkpoint (diff shown before `db:migrate`), additive SQL only, and a `DATABASE_URL` check.
- **A timed-out case keeps spending (A9)** → bounded by the 15-minute cap. The cost cap counts known costs only (the spec accepts this). Tracked as a follow-up: an AbortSignal on `LLMProvider`.
- **Background runs die on restart** → per-case rows are already persisted (AC-55), AC-30 presents `failed/interrupted`, and a new run is allowed.
- **`eval.json` is a contention point for three UI tasks** → T10 owns it and pre-adds every key. T11–T13 report missing keys instead of editing the file.
- **T4 touches the live review path** → a pure move plus re-exports, and the full server suite plus `reviews.it` must stay green.
- **Contract drift between copies** → a new byte-identical file and the parity test in `verify:l06`.
- **Line-based matching limits** (spec §Scoring) → deliberate and documented. Not mitigated.
- **(A2) T18/T19 generalise shipped code** (store interface, executor arms) → existing T5/T7/T8 tests stay in the acceptance lists; the agent path stays a 1-arm special case.
- **(A2) Skill runs double cost** (2N calls) → the US$2 cap covers both arms, there are call-count hints (AC-78), and the cheap `skill_eval` default.
- **(A2) Dry-run is an unpersisted model call** → rate-limited 10/min per workspace (live-checked), one call, and validation before the call.
- **(A2) Migration 0015 on a shared DB** → T15 checkpoint, additive only.
- **The cost of AC-53 runs** (~$0.02 × 8 cases × 3 runs) → trivial, and capped at $2 per run.

## Red-flags check
- [x] Every requirement (AC-1..AC-78) maps to a task (table below)
- [x] Every task header cites AC-IDs; the AC → task → test table covers every AC
- [x] No specification was authored or edited; gaps A1–A10 were resolved by spec Amendment 1
- [x] Execution mode recorded (multi-agent, Sonnet implementers) and the plan is shaped for it
- [x] Dependencies form a DAG (W1 → W6, no cycles)
- [x] Concurrent tasks have non-overlapping owned paths:
  - W1: T1 (db), T2 (contracts), T3 (evals pure files);
  - W2: T4 (reviews + `_shared`), T5 (evals repo/mappers), T10 (client hooks/components/eval.json);
  - W3: T6, T7 (separate evals files), T11 (FindingCard), T12 (agents/[id] + agents.json), T13 (app/eval + nav).
  - W7: T15 (db + migrations it test), T16 (contracts + `lib/feature-models.ts` + parity test), T17 (evals pure files + new case-input/execute-case);
  - W8: T18 (repository/mappers), T22 (client hooks, `components/eval`, `eval.json`, prompt-diff move);
  - W9: T19 (run-service/executor + run tests), T20 (case-service/dry-run-service + case tests), T23 (FindingCard + AgentEditor EvalsTab), T24 (skills/[id] + SkillEditor + app/eval).
- [x] Every Acceptance is a command, a named test, or a concrete live check
- [x] The edit to an existing shared contract (`FindingRecord.eval_case_id`) is called out explicitly
- [x] (A2) The `platform.ts` `FeatureModelId`/`FEATURE_MODELS` edit and the nullable `EvalSuiteRun.agent_id`/`agent_config` are called out explicitly (T16)
- [x] (A2) Spec gaps B1–B8 are listed at the top as labelled assumptions; the spec was not edited

## AC → task → test traceability
| AC | Task(s) | Test(s) |
|---|---|---|
| AC-1 | T11 | `FindingCard.test.tsx` › enabled with decision / disabled + tooltip |
| AC-2 | T6, T11 | `test_preview_persists_nothing`; `EvalCasePreviewModal.test.tsx` › open/close no create |
| AC-3 | T6, T8 | `test_accepted_creates_must_find_confirmed`; `test_accepted_201_must_find_confirmed` |
| AC-4 | T6, T8, T11 | `test_dismissed_creates_must_not_flag_draft`; `test_dismissed_draft_then_confirm`; "Save as draft" label test |
| AC-5 | T6, T8 | `test_undecided_422`; `test_undecided_422_no_row` |
| AC-6 | T6 | `test_no_agent_422` |
| AC-7 | T3, T6 | `snapshot.test.ts` › extractFragment diff_unavailable; `test_diff_unavailable_422` |
| AC-8 | T3, T6 | `snapshot.test.ts` › fragment_too_large; `test_fragment_too_large_422_no_truncation` |
| AC-9 | T1, T5, T6, T8 | `test_idempotent_created_false`; `test_idempotent_200_created_false_and_raw_duplicate_rejected` |
| AC-10 | T4, T8, T11 | `reviews-helpers.test.ts` › eval_case_id; `test_pulls_reviews_carry_eval_case_id`; `FindingCard.test.tsx` › "Eval case created" |
| AC-11 | T6, T8 | `test_snapshot_immutable_after_pr_change`; `test_case_unchanged_after_pr_and_finding_update` |
| AC-12 | T3, T6 | `snapshot.test.ts` › rangeInFragment; `test_invalid_range_422` |
| AC-13 | T3, T5, T12, T18 | `scoring.test.ts` › `got` = in-zone kept findings; `EvalsTab.test.tsx` › status rows + caption + badge; (A2) latest result from any scope → `test_single_case_run_202_one_result_scope_label` |
| AC-14 | T6, T8, T12 | `test_confirm_draft_bumps_updated_at`; `test_dismissed_draft_then_confirm`; `EvalsTab.test.tsx` › Confirm |
| AC-15 | T6, T12, T20 | `test_patch_ignores_input_diff`, `test_invalid_range_422`; `EvalsTab.test.tsx` › edit modal; (A2) `test_patch_finding_case_diff_unchanged` |
| AC-16 | T1, T6, T8, T12 | `test_delete_case_keeps_run_result_snapshot`; `EvalsTab.test.tsx` › delete confirm |
| AC-17 | T7 | `test_provider_not_configured_0_calls` |
| AC-18 | T7 | `test_no_confirmed_cases_422_no_run` |
| AC-19 | T7, T8, T10, T12, T13 | `test_start_returns_running_then_completes`; `test_start_202_then_poll_completed_no_product_rows`; `EvalsTab.test.tsx` › Run disabled + aria-busy |
| AC-20 | T7 | `test_messages_exclude_hidden_expectation` |
| AC-21 | T7 | `test_offhunk_finding_dropped_with_reason` |
| AC-22 | T7, T9 | `eval-run-snapshot.test.ts` › run uses the case snapshot taken at start |
| AC-23 | T3 | `snapshot.test.ts` › datasetVersion order-independent / updated_at sensitive |
| AC-24 | T3, T7 | `snapshot.test.ts` › skill hash; `test_config_snapshot_fields_and_skill_hash` |
| AC-25 | T7 | `test_one_call_per_case_sequential` |
| AC-26 | T7 | `test_case_timeout_error` (late cost not added to the cap total) |
| AC-27 | T7 | `test_time_cap_partial`, `test_cost_cap_partial`, `test_time_cap_skipped_rows_persisted` |
| AC-28 | T7, T8 | `test_409_while_running`; `test_second_start_409` |
| AC-29 | T7 | `test_one_error_completed_all_error_failed` (`failed/all_errored`) |
| AC-30 | T5, T7, T8 | `mappers.test.ts` › stale, row unchanged; `test_stale_running_allows_new_run`; `test_stale_running_reads_failed_interrupted` |
| AC-31 | T7, T8 | `test_run_detail_all_fields`; `test_start_202_then_poll_completed_no_product_rows` |
| AC-32 | T7 | `test_finish_log_entry` |
| AC-33 | T3, T9 | `scoring.test.ts` › scoring makes 0 LLM calls |
| AC-34 | T3, T9 | `scoring.test.ts` › boundary / other file / adjacent / dropped |
| AC-35 | T3, T9 | `scoring.test.ts` › formula table incl. must_not_flag lowers precision |
| AC-36 | T3, T10 | `scoring.test.ts` › n/a cases; `eval.utils.test.ts` › fmtPct(null) |
| AC-37 | T12, T23 | `EvalsTab.test.tsx` › metrics block + dashboard link; (A2) `test_metrics_ignore_newer_single_case_run` |
| AC-38 | T10, T12, T22 | `MetricCards.test.tsx` › same / different dataset / n/a; (A2) `test_full_suite_only_baseline` |
| AC-39 | T10, T12, T13 | `MetricCards.test.tsx`/RunMeta; `EvalDashboard.test.tsx` › four meta fields |
| AC-40 | T13 | `RunDetailModal.test.tsx` (expected/got per AC-13) |
| AC-41 | T13 | `AgentEvalView.test.tsx` › Compare 1/3 disabled, 2 opens; `CompareModal.test.tsx` › deltas |
| AC-42 | T13 | `prompt-diff.test.ts`; `CompareModal.test.tsx` › unchanged text |
| AC-43 | T13 | `CompareModal.test.tsx` › dataset warning |
| AC-44 | T13, T24 | `AgentEvalView.test.tsx` › regression banner; (A2) `test_banner_ignores_single_case` |
| AC-45 | T13 | `nav.test.ts` › Eval Dashboard item, order intact, active key |
| AC-46 | T8, T13, T18, T24 | `EvalDashboard.test.tsx` › two-agent fixture with case and run counts; `GET /eval-agents` in `evals.it.test.ts`; (A2) latest = full-suite → `test_agent_view_headline_full_suite_only`, `mappers.test.ts` |
| AC-47 | T13 | `AgentEvalView.test.tsx` › "N runs on the M-case gold set", Run eval, Recent runs |
| AC-48 | T10, T11, T12, T13 | `eval.json` keys; hardcoded-label grep in each UI task's Acceptance |
| AC-49 | T6, T7, T8 | `test_foreign_workspace_404`; `test_foreign_agent_404`; `test_foreign_ids_404_codes` |
| AC-50 | T2, T8, T9, T16 | `eval-contracts-parity.test.ts` (extended in T16 to the new shapes + `FeatureModelId`); route schemas = contracts (`routes-smoke`, it tests) |
| AC-51 | T9, T25 | `cd server && pnpm verify:l06` green; red on a broken formula; (A2) + `snapshot.test.ts`, red on a broken `deltaMetrics` |
| AC-52 | T14 | manual: Evals tab badge ≥ 8 confirmed (≥ 5 must_find, ≥ 3 must_not_flag) |
| AC-53 | T14 | manual: Compare screenshots v1→v2, v1→v3 on one dataset_version |
| AC-54 | T1, T5, T6, T8 | `test_case_of_deleted_agent_404`; `test_agent_delete_cascades_runs_cases_404` |
| AC-55 | T5, T7, T8, T13 | `test_result_row_written_before_next_case`, `test_crash_midrun_keeps_written_results`; `test_progressive_results_visible_during_run`, `test_interrupted_run_keeps_written_results`; `RunDetailModal.test.tsx` › running run shows partial results |
| AC-56 | T3, T5, T7, T8, T12 | `scoring.test.ts` › skipped not passed; `mappers.test.ts` › skipped latest; `test_case_cap_52_cases_partial`; `test_case_cap_rows_listed_as_skipped`; `EvalsTab.test.tsx` › skipped row |
| AC-57 | T17, T20, T21, T22, T23, T24 | `test_execute_case_one_call`; `test_dry_run_one_call_result_fields`, `test_skill_dry_run_treatment_only_one_call`, `test_dry_run_messages_exclude_hidden_expectation`; `test_dry_run_one_call_and_row_counts_unchanged`; `test_dry_run_result_fields_cost_dash`; `test_preview_buttons_order_and_dry_run_result` |
| AC-58 | T20, T21 | `test_dry_run_persists_nothing`; `test_dry_run_one_call_and_row_counts_unchanged` |
| AC-59 | T20, T21 | `test_dry_run_validation_codes_zero_calls`, `test_dry_run_502_llm_failed`, `test_dry_run_504_eval_timeout`; `test_dry_run_codes_zero_calls` |
| AC-60 | T22, T23 | `test_buttons_order_cancel_runcase_save`, `test_pending_disables_runcase_and_save`, `test_outdated_after_edit`; `test_preview_dry_run_pending_disables` |
| AC-61 | T21, T25 | live curl loop → 11th request `429 rate_limited`, no LLM call (rate limit is off under NODE_ENV=test) |
| AC-62 | T15, T17, T18, T19, T21, T23, T24 | `test_dataset_version_single_case_equals_one_element_set`; `test_single_case_scope_mapped`; `test_single_case_run_scope_and_dataset_version`; `test_single_case_run_202_one_result_scope_label`; `test_row_run_confirmed_posts_case_id`; `test_runs_table_single_case_label` |
| AC-63 | T19, T21, T23 | `test_single_case_draft_422_case_not_confirmed`, `test_single_case_foreign_case_404`, `test_single_case_409_while_running`; `test_single_case_draft_422_foreign_404_running_409`; `test_row_run_disabled_for_draft` |
| AC-64 | T18, T22, T23, T24 | `mappers.test.ts` › agent summary latest = full-suite; `test_full_suite_only_baseline`; `test_metrics_ignore_newer_single_case_run`; `test_agent_view_headline_full_suite_only`, `test_banner_ignores_single_case` |
| AC-65 | T22, T23, T24 | `test_editor_fields_and_file_from_diff`; `test_new_case_opens_editor_agent_owner`; `test_skill_tab_present_cases_actions` |
| AC-66 | T17, T20, T22 | `test_parse_manual_diff_rejects_two_files_deletion_only_garbage`, `test_parse_manual_diff_60001_too_large`; `test_manual_invalid_diff_cases`, `test_manual_60001_too_large`, `test_manual_off_hunk_invalid_range`; `test_invalid_diff_message` |
| AC-67 | T15, T18, T20, T21 | `test_manual_case_origin_and_null_meta`; `test_manual_must_not_flag_confirmed_origin_manual`; `test_manual_case_create_confirmed_both_kinds` |
| AC-68 | T20, T21, T23 | `test_patch_manual_diff_rederives_file_bumps_updated_at`, `test_patch_finding_case_diff_unchanged`; `test_patch_manual_diff_new_dataset_version_next_run`; EvalCaseModal manual-diff edit in `EvalsTab.test.tsx` |
| AC-69 | T17, T20 | `test_manual_no_meta_neutral_task_no_description`, `test_manual_title_only_no_number_author`; `test_manual_no_meta_neutral_framing` |
| AC-70 | T24 | `test_skill_tab_present_cases_actions` |
| AC-71 | T15, T19, T21 | `test_skill_run_two_calls_per_case_control_has_no_skill`; `test_skill_run_2_calls_per_case_arms_persisted` |
| AC-72 | T16, T17, T19, T21 | parity › `FeatureModelId` incl. `skill_eval`; `test_skill_snapshot_fields`; `test_skill_run_snapshot_fields_and_feature_model`; `test_skill_run_model_follows_skill_eval_setting` |
| AC-73 | T15, T17, T18, T19, T21 | `test_delta_treatment_minus_control`, `test_delta_null_when_either_na`; `test_skill_run_maps_arms_and_delta`; `test_skill_run_arms_metrics_and_delta`; `test_skill_run_2_calls_per_case_arms_persisted` |
| AC-74 | T24 | `test_skill_run_view_arms_delta_cost`, `test_skill_compare_body_diff_one_line`, `test_skill_compare_dataset_warning` |
| AC-75 | T19, T21 | `test_skill_run_cost_cap_covers_both_arms`, `test_skill_run_log_agent_calls_2x`, `test_skill_run_409_and_no_confirmed_422`; `test_skill_run_partial_case_cap_and_409` |
| AC-76 | T15, T18, T20, T21 | `test_skill_case_of_deleted_skill_404`; `test_agent_routes_exclude_skill_cases_and_vice_versa`, `test_skill_delete_cascades_runs_cases_404` |
| AC-77 | T18, T21, T24 | `test_eval_skills_summary`; `test_dashboard_skills_section` |
| AC-78 | T22, T23, T24, T25 | `test_call_count_hint_values`, `test_dry_run_result_fields_cost_dash`; `test_call_count_hints_run_all_and_row`; `test_run_skill_evals_hint_2n`, `test_skill_run_view_arms_delta_cost`; live check |
