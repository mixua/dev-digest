# Implementation Plan: Multi-Agent Review (HW07 feature A)

## Overview
Start several agents on one PR as one persisted **multi-run**, run them concurrently, and show the
results in Columns / Tabs views with a server-side cross-agent grouping ("Where agents disagree").
Source: `specs/multi-agent-review.md` (SPEC-2026-12-18-multi-agent-review, approved). Reuses the
existing executor, SSE, trace drawer, FindingCard and HW06 eval-case flow unchanged.

## Execution mode
multi-agent (parallel) — set by the HW07 brief: max 3–5 Sonnet implementers, non-overlapping owned
paths, implementers write no tests. 4 tasks: Wave 1 = T1 (foundation), Wave 2 = T2 ‖ T3 ‖ T4.

## Requirements (verified)
- R1 (AC-1…7): PR-page "Run Review ▾" multi-select picker replaces `RunReviewDropdown`; "View multi-agent run" link.
- R2 (AC-8…15): `POST /pulls/:id/multi-agent-runs` — validated, workspace-scoped, rate-limited, parent + linked children, concurrent fan-out, per-agent failure isolation.
- R3 (AC-16…23): Configure run page with history-based estimates and AC-18 total line.
- R4 (AC-24…31): results page (by id), live status, View trace, failed columns, GLOBAL nav, sidebar → latest.
- R5 (AC-32…38): Columns and Tabs+detail modes; Accept/Dismiss/Learn(disabled)/Turn into eval case.
- R6 (AC-39…44): pure server grouping (file ∧ line overlap ∧ Jaccard ≥ 0.3, transitive), takes, conflicts, ordering.
- R7 (AC-45…48): "Where agents disagree" block + "Show only conflicts".
- R8 (AC-49): latest multi-run of workspace / of PR, `200 null` when none.
- R9 (AC-50/51): demo + 1-vs-3 control measurement — manual, main session.

## Open questions & recommendations
- Q: AC-43 "different severities" — compare per-agent **takes** (each agent's highest severity in the group) or raw members? → default: takes (one agent flagging WARNING+SUGGESTION alone is not a conflict).
- Q: Configure run opened with `?prId` of a PR outside the active repo? → default: results page passes `?prId=&repoId=`; Configure lists PRs of `repoId ?? activeRepo`.
- Rec: set the parent link **at insert time** in a new `repository/multi-agent.repo.ts` (one transaction: parent + child `agent_runs` rows with `multi_agent_run_id`). Then `run-executor.ts` changes only for AC-12 (concurrency) — no AC-10 hook needed there, and `run.repo.ts`/`service.ts` stay untouched.
- Rec: `service.ts` is not in *Ownership*, so `multi-agent-service.ts` repeats the ~15-line "create rows → fire `executor.executeRuns` (void + catch)" pattern from `service.ts:263-298` instead of extending `runReview`.
- Rec: delete `RunReviewDropdown/**` (incl. its test) once `PrDetailHeader` no longer imports it — spec allows it; keeps dead code out.
- Rec: keep `PrDetailHeader` props unchanged (`onRunStart`/`onRunsStarted` become unused) — `pulls/[number]/page.tsx` is not owned.

## Affected modules & contracts
- server/reviews — new multi-agent service, grouping, repo file, 5 routes, concurrent loop in executor.
- server/db — `agent_runs.multi_agent_run_id` + generated migration 0016.
- client — new route tree `/multi-agent-review`, PR-page picker, hooks, i18n, nav GLOBAL group.
- Contracts: **new** `vendor/shared/contracts/multi-agent.ts` (both copies, byte-identical) + one export line in both `vendor/shared/index.ts`. No existing contract edited; `observability.ts` untouched.

### Canonical contract (T1 writes exactly this; T2–T4 consume)
```ts
import { z } from 'zod';
import { Severity, Verdict } from './findings.js';
import { FindingRecord } from './review-api.js';

export const MultiAgentStartRequest = z.object({
  agent_ids: z.array(z.string().uuid()).min(1).max(10)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'agent_ids must be distinct' }),
}).strict();
export const MultiAgentStartResponse = z.object({
  id: z.string(), pr_id: z.string(),
  runs: z.array(z.object({ run_id: z.string(), agent_id: z.string(), agent_name: z.string() })),
});
export const MultiAgentRunStatus = z.enum(['running', 'done', 'failed', 'cancelled']);
export const MultiAgentColumn = z.object({
  run_id: z.string(), agent_id: z.string().nullable(), agent_name: z.string(),
  status: MultiAgentRunStatus, error: z.string().nullable(),
  verdict: Verdict.nullable(), score: z.number().int().nullable(), summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(), cost_usd: z.number().nullable(),
  tokens_in: z.number().int().nullable(), tokens_out: z.number().int().nullable(),
  findings: z.array(FindingRecord),
});
export const FindingGroupMember = z.object({
  finding_id: z.string(), run_id: z.string(), agent_id: z.string().nullable(), agent_name: z.string(),
  severity: Severity, title: z.string(), start_line: z.number().int(), end_line: z.number().int(),
});
export const GroupTakeVerdict = z.union([Severity, z.enum(['did_not_flag', 'failed', 'pending'])]);
export const GroupTake = z.object({ run_id: z.string(), agent_name: z.string(), verdict: GroupTakeVerdict });
export const FindingGroup = z.object({
  id: z.string(), file: z.string(), line: z.number().int(), title: z.string(), is_conflict: z.boolean(),
  members: z.array(FindingGroupMember), takes: z.array(GroupTake),
});
export const MultiAgentRunDetail = z.object({
  id: z.string(), pr_id: z.string(), pr_number: z.number().int(), pr_title: z.string(),
  repo_id: z.string(), repo_full_name: z.string(), head_sha: z.string().nullable(), ran_at: z.string(),
  agent_count: z.number().int(), total_duration_ms: z.number().int().nullable(), total_cost_usd: z.number().nullable(),
  columns: z.array(MultiAgentColumn), groups: z.array(FindingGroup),
});
export const MultiAgentLatest = z.object({ id: z.string(), pr_id: z.string(), pr_number: z.number().int(), repo_id: z.string() }).nullable();
export const AgentRunEstimate = z.object({
  agent_id: z.string(), avg_duration_ms: z.number().nullable(), avg_cost_usd: z.number().nullable(), sample_size: z.number().int(),
});
// + `export type X = z.infer<typeof X>` for every schema above.
```
(Verify `Verdict` is exported from `contracts/findings.ts`; if `review-api.ts` re-uses it, mirror that.)

### Endpoints (T2 implements, T1 hooks call)
| Method/path | Body / response | Notes |
|---|---|---|
| `POST /pulls/:id/multi-agent-runs` | `MultiAgentStartRequest` → `MultiAgentStartResponse` | rateLimit `{max:10, timeWindow:'1 minute'}` like `routes.ts:29` |
| `GET /multi-agent-runs/:id` | → `MultiAgentRunDetail` | 404 cross-workspace |
| `GET /multi-agent-runs/latest` | → `MultiAgentLatest` | static route, wins over `:id` |
| `GET /pulls/:id/multi-agent-runs/latest` | → `MultiAgentLatest` | 404 if PR not in workspace |
| `GET /multi-agent-runs/estimates` | → `AgentRunEstimate[]` (all workspace agents) | |

## Architecture changes
- `server/src/db/schema/runs.ts` (infra): `multiAgentRunId: uuid('multi_agent_run_id').references(() => multiAgentRuns.id, { onDelete: 'set null' })` on `agentRuns` + index `agent_runs_multi_agent_run_idx` (3rd-arg `(t) => ({...})` style as `schema/context.ts:46`).
- `server/src/modules/reviews/repository/multi-agent.repo.ts` (infra): all new queries.
- `server/src/modules/reviews/multi-agent-grouping.ts` (pure domain, no imports beyond shared types).
- `server/src/modules/reviews/multi-agent-service.ts` (application): orchestration, uses `ReviewRunExecutor`, `container.agentsRepo`, the repo fns.
- `server/src/modules/reviews/routes.ts` (transport): 5 routes appended.
- `server/src/modules/reviews/run-executor.ts`: `for…await` (`:134-160`) → `Promise.all(jobs.map(async …))`.
- client RSC boundary: all new pages/components are `"use client"` (TanStack Query + router), like `app/eval/page.tsx`.

## Design sources (UI tasks)
PNG + `.txt`: `/Users/alexmedvid/Documents/mixua/dev-digest/course_artefacts/Lesson 07/design/` — `picker-0.png` (PR picker), `28.png` (Configure run), `29.png` (no PR picked), `46.png` (no agents), `30.png` (Columns + disagree block), `31.png` (Tabs + detail), `conflicts-on.png` (toggle on).
Lab HTML is a bundled standalone file; extract the JSX once (main session, before Wave 2):
```bash
mkdir -p /tmp/lab07-design && python3 -I - "/Users/alexmedvid/Documents/mixua/dev-digest/course_artefacts/Lesson 07/Lab 07/DevDigest Design (standalone).html" <<'EOF'
import sys,re,json,base64,gzip
s=open(sys.argv[1],encoding='utf-8').read()
man=json.loads(re.search(r'<script type="__bundler/manifest"[^>]*>(.*?)</script>',s,re.S).group(1))
names={'8bb91114-8a76-4355-9558-9ec1fd552eac':'screen_multiagent.jsx','0d4883bb-3839-4df2-925e-1cceabefb47d':'components2.jsx'}
for k,n in names.items():
    v=man[k]; d=base64.b64decode(v['data']); d=gzip.decompress(d) if v.get('compressed') else d
    open('/tmp/lab07-design/'+n,'wb').write(d)
EOF
```
- `/tmp/lab07-design/screen_multiagent.jsx`: `AgentFindingMini`, `AgentColHeader`, `ColumnsView`, `TabsView`, `ConflictsSection`, `MetaRow` (→ T3); `PersonaPickCard`, `RunConfig`, `ScreenMultiAgent` (→ T4 Configure).
- `/tmp/lab07-design/components2.jsx`: `RunReviewDropdown` (lab version with "Pick agents to run" panel, → T4 picker).
Design is reference for layout/tokens only; spec copy wins (D-6/D-7/D-8: no "did not flag" notes, "Start new review", "parallel fan-out").

## Phased tasks

### Phase 1 — Foundation (Wave 1)
- **T1 [AC-10, AC-18] Contracts, schema + migration, client data layer**
  - **AC-IDs:** AC-10 (column), AC-18 (formatter); enables all others.
  - **Action:**
    1. Create `server/src/vendor/shared/contracts/multi-agent.ts` with the canonical contract above; `cp` it to `client/src/vendor/shared/contracts/multi-agent.ts` (byte-identical — check `cmp`). Append `export * from './contracts/multi-agent.js';` to both `vendor/shared/index.ts` (after `observability.js`, line 26). Check ASCII quote delimiters (server INSIGHTS: curly quotes → TS1127).
    2. `server/src/db/schema/runs.ts`: add `multiAgentRunId` column + index as in *Architecture changes*. Then `cd server && pnpm db:generate` → expect `src/db/migrations/0016_*.sql` + `meta/0016_snapshot.json` + `_journal.json` entry. SQL must be only `ALTER TABLE agent_runs ADD COLUMN multi_agent_run_id uuid` + FK `ON DELETE set null` + `CREATE INDEX`. **STOP — do not run `pnpm db:migrate`; main session shows the SQL to the user, then migrates.**
    3. `client/src/lib/hooks/multiAgentReview.ts` (`"use client"`, `import type` only from `@devdigest/shared`, `api` from `../api`), pattern of `hooks/reviews.ts`:
       `useMultiAgentRun(id)` (key `["multi-agent-run", id]`, `refetchInterval` 3000 while any column `running`); `useStartMultiAgentRun()` (POST, `onSuccess` invalidates `["pr-runs", prId]`, `["pr-active-runs", prId]`, `["reviews", prId]`, `["multi-agent-latest"]`); `useLatestMultiAgentRun()` (`["multi-agent-latest"]`); `useLatestMultiAgentRunForPr(prId)` (`["multi-agent-latest", prId]`); `useMultiAgentEstimates()` (`["multi-agent-estimates"]`); `useMultiAgentFindingAction(multiRunId)` = wraps `useFindingAction` (`reviews.ts:154`), passes `prId`, and also invalidates `["multi-agent-run", id]`. Add `export * from "./multiAgentReview";` to `client/src/lib/hooks/index.ts`.
    4. `client/src/app/multi-agent-review/_lib/format.ts` (pure): `formatDurationMs(ms|null)` → `"8.2s"`/`"n/a"`; `formatEstimate(e|undefined)` → `"8.2s · $0.06"` / `"8.2s · n/a"` / `"n/a"` (AC-16); `formatTotalLine(estimates)` → AC-18 three cases (`"≈ 8.2s · $0.20 · parallel fan-out"`, `"… · K without history"`, `"≈ n/a · parallel fan-out"`); reuse `formatCost` from `src/lib/cost.ts`. Use `"en-US"` for numbers (client INSIGHTS).
    5. `client/messages/en/multiAgentReview.json`: all keys for the feature, namespaces `picker`, `configure`, `results`, `columns`, `tabs`, `disagree`, `nav` — every literal string in spec AC-1…AC-48 (e.g. `picker.title` "Pick agents to run", `picker.clear` "Clear", `picker.run` "Run multi-agent review ({count})", `picker.noEnabled` "No enabled agents", `picker.viewLatest` "View multi-agent run", `configure.title` "Run a Multi-Agent Review", `configure.pickPrFirstTitle`/`Body`, `configure.noAgentsTitle` "No agents selected"/`Body`, `configure.noPrs`, `results.startNew` "Start new review", `results.notFound`, `results.noRunsLeft` "This multi-run has no agent runs left", `results.summary` "{count} agents · parallel fan-out · {duration} total · {cost}", `columns.noFindings` "No findings from this agent", `columns.findingsCount`, `columns.running` "Running…", `status.failed/cancelled/running`, `results.noDetail` "No further detail", `tabs.learnTooltip` "Memory is not available yet", `disagree.title` "Where agents disagree", `disagree.onlyConflicts` "Show only conflicts", `disagree.noConflicts` "No conflicts — every agent agrees on every group", `disagree.noFindings` "No findings to compare", `disagree.didNotFlag` "did not flag", `disagree.failed`, `disagree.pending`, `common.unknownAgent` "Unknown agent"). T3/T4 may **not** edit this file; a missing key is reported to the main session.
  - **Module:** server + client · **Type:** backend + ui
  - **Skills to use:** zod, drizzle-orm-patterns, postgresql-table-design, typescript-expert, frontend-architecture, react-best-practices
  - **Owned paths:** `server/src/vendor/shared/contracts/multi-agent.ts`, `client/src/vendor/shared/contracts/multi-agent.ts`, `server/src/vendor/shared/index.ts`, `client/src/vendor/shared/index.ts`, `server/src/db/schema/runs.ts`, `server/src/db/migrations/0016_*.sql`, `server/src/db/migrations/meta/_journal.json`, `server/src/db/migrations/meta/0016_snapshot.json`, `client/src/lib/hooks/multiAgentReview.ts`, `client/src/lib/hooks/index.ts`, `client/src/app/multi-agent-review/_lib/format.ts`, `client/messages/en/multiAgentReview.json`
  - **Depends-on:** none
  - **Risk:** medium (migration; contract is the parallel interface)
  - **Known gotchas:** two vendored copies are not auto-synced; client value import from `@devdigest/shared` 500s in Next dev — hooks use `import type` only; never hand-write SQL.
  - **Acceptance:** `cmp server/src/vendor/shared/contracts/multi-agent.ts client/src/vendor/shared/contracts/multi-agent.ts` exits 0; `cd server && pnpm typecheck`; `cd client && pnpm typecheck && pnpm test` green; exactly one new `0016_*.sql` with only the ADD COLUMN/FK/INDEX statements; `grep -n "^import [^t]" client/src/lib/hooks/multiAgentReview.ts` shows no value import from `@devdigest/shared`.

### Phase 2 — Feature (Wave 2: T2 ‖ T3 ‖ T4, after T1 + migration applied)
- **T2 [AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-25, AC-26, AC-35, AC-39, AC-40, AC-41, AC-42, AC-43, AC-44, AC-49] Server: start, read, grouping, latest, estimates, concurrency**
  - **Action:**
    1. `repository/multi-agent.repo.ts` (fns taking `db: Db`, style of `repository/run.repo.ts`): `createMultiRun(db, {workspaceId, prId, agents})` — `db.transaction`: insert `multi_agent_runs`, then one `agent_runs` row per agent (`status:'running'`, `source:'local'`, provider/model, **`multiAgentRunId`**) → `{ id, runs }`; `getMultiRun(db, workspaceId, id)` joined with `pull_requests` (+ `repos.fullName`); `childRuns(db, id)` = `agent_runs` left-join `agents.name` where `multi_agent_run_id = id`; `reviewsForRuns(db, runIds)` — copy of `review.repo.ts:58-79` filtered by `inArray(reviews.runId, runIds)` (keeps `evalCaseId`); `latestMultiRun(db, workspaceId, prId?)` ordered `ran_at desc limit 1` joined PR → `{id, pr_id, pr_number, repo_id} | null`; `recentDoneRuns(db, workspaceId, agentId, 10)` (`status='done'`, `ran_at desc`).
    2. `multi-agent-grouping.ts` (pure, **no** provider/LLM import): `export const TITLE_SIMILARITY_THRESHOLD = 0.3`; `titleTokens`, `jaccard`, `groupFindings(columns)` per spec *Grouping definition*: union-find over findings of `done` columns (same file ∧ `a.start ≤ b.end && b.start ≤ a.end` ∧ jaccard ≥ 0.3); takes per roster column (done → highest severity CRITICAL>WARNING>SUGGESTION or `did_not_flag`; failed/cancelled → `failed`; running → `pending`); `is_conflict` = some other `done` column `did_not_flag` OR distinct severities among takes; representative title = highest-severity member, tie → first roster column, then lowest start line; `line` = min start; `id` = smallest member finding id; order conflicts first → file → line → id.
    3. `multi-agent-service.ts` class `MultiAgentService(container)`: `start(workspaceId, prId, agentIds, logger)` — `repo.getPull` → `NotFoundError` (AC-11); resolve every id via `container.agentsRepo.getById` → `new AppError('agent_not_found', …, 404)` before any insert (AC-9); `getRepo`; `createMultiRun`; `void new ReviewRunExecutor(container, new ReviewRepository(container.db), container.agentsRepo).executeRuns(...).catch(log)` (pattern `service.ts:293-295`); `read(workspaceId, id)` → `NotFoundError` when missing/other workspace (AC-25); columns sorted by agent name (deleted agent → "Unknown agent"); status normalised to the 4-value enum; verdict/score/summary from the run's review, findings via `findingRowToDto` (`helpers.ts:38`); `total_duration_ms` = max known, `total_cost_usd` = sum known or null; `groups` = `groupFindings(columns)`; `latest(workspaceId)`, `latestForPr(workspaceId, prId)` (PR check → 404); `estimates(workspaceId)` over `agentsRepo.list` → avg duration of done runs, avg cost over non-null costs only, `sample_size` (AC-16).
    4. `routes.ts`: append the 5 endpoints (table above) with zod `schema: { params: IdParams, body: MultiAgentStartRequest, response: {200: …} }`; start route `config.rateLimit {max:10, timeWindow:'1 minute'}` (AC-15). Register `/multi-agent-runs/latest` and `/estimates` before `/:id`. Update the header comment list.
    5. `run-executor.ts:134-160`: replace the `for … await` with `await Promise.all(jobs.map(async ({ agent, runId }) => { /* unchanged body */ }))` — body already catches per agent, so no rejection escapes (AC-12, AC-13, D-2). No other edit.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
  - **Owned paths:** `server/src/modules/reviews/multi-agent-service.ts`, `server/src/modules/reviews/multi-agent-grouping.ts`, `server/src/modules/reviews/repository/multi-agent.repo.ts`, `server/src/modules/reviews/routes.ts`, `server/src/modules/reviews/run-executor.ts`
  - **Depends-on:** T1 (and migration applied by main session)
  - **Risk:** medium (concurrency change affects `{all:true}`)
  - **Known gotchas:** `RunLogger` is message-first, no `warn` (`runLog.info(msg, data)`); `.js` import suffixes; workspace check before any read (server INSIGHTS 2026-12-06 cache leak); POST without body arrives as `null` (body here is required, so a missing body → 422, which is correct); routes must not import `db/schema` (go through service/repo); `reviews.it.test.ts` is timing-sensitive — stop dev servers before judging.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green; `grep -nE "llm|provider|embed" server/src/modules/reviews/multi-agent-grouping.ts` returns nothing (AC-39); `git diff hw-base -- server/src/modules/reviews/run-executor.ts` touches only the loop; manual curl on :3101: start with 3 ids → 200 with 3 runs while rows `running`; duplicate ids → 422; 11th call/min → 429.

- **T3 [AC-14, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-45, AC-46, AC-47, AC-48] Client: results page (Columns, Tabs, disagree block)**
  - **Action:** route `client/src/app/multi-agent-review/[id]/page.tsx` (`"use client"`, `AppShell` crumb like `app/eval/page.tsx`, `useParams`) → `_components/`:
    - `MultiAgentResults` (container): `useMultiAgentRun(id)`; 404 (`ApiError` status 404) → not-found state + link `/multi-agent-review/new` (AC-25); header per design 30/31: **Start new review** → `/multi-agent-review/new?prId=<pr_id>&repoId=<repo_id>`, title, "N selected agents · parallel", Columns|Tabs toggle (local state, default Columns, `role="tablist"`/buttons with `aria-pressed`), "#n title", summary line (`formatDurationMs`, cost "—" when null) (AC-24); zero columns → "This multi-run has no agent runs left" + Start new review (AC-32).
    - Live: `useRunEvents(runningRunIds)` (`reviews.ts:186`); latest line per column = last event with that `runId`; when `running` flips false → `refetch()` (plus the hook's polling) (AC-27). No stream once nothing is running (empty array → effect no-op).
    - `ColumnsView` (design 30, lab `ColumnsView`/`AgentColHeader`/`AgentFindingMini`): CSS grid `repeat(min(n,4), 1fr)` wrapping; header name, "duration · $cost" or "Running…", `CircularScore`; compact cards (severity icon, title, `file:line`) clickable/keyboard → switch to Tabs, select that agent, expand that finding (AC-32, AC-33); footer **View trace** + "N findings"; failed/cancelled → status text + error or "No further detail", no list (AC-29, AC-14).
    - `TabsView` (design 31, lab `TabsView`): `Tabs` kit, label "<agent> <score>"; summary card (score ring, name, summary via `Markdown`, View trace, duration, cost); findings via **reused** PR-page `FindingCard` (`f`, `defaultExpanded` for the deep-linked one, `onAction` → `useMultiAgentFindingAction`, `pending`, `repoFullName`, `headSha`, `prId`) (AC-34, AC-35, AC-37, AC-38).
    - Learn: add **one** optional prop `extraActions?: React.ReactNode` to `FindingCard`, rendered between Dismiss and the eval-case action; default `undefined` → PR page unchanged. Results pass a disabled `Button` "Learn" wrapped in `<span title={t("tabs.learnTooltip")}>`, no handler (AC-36).
    - View trace: mount the existing default export `RunTraceDrawer` from `../../repos/[repoId]/pulls/[number]/_components/RunTraceDrawer` with `runId, agentName, prNumber, findings, running, onClose` (AC-28).
    - `DisagreeBlock` (design 30/31 + `conflicts-on.png`, lab `ConflictsSection`): below both modes; rows `file:line` + title + one cell per take (agent name + `SeverityChip`/text "did not flag"/"failed"/"pending" — text, not colour only); row expand → members list (agent, severity, title, `file:start-end`) (AC-45, AC-46); `Toggle` "Show only conflicts" default off → filter `is_conflict`, empty → "No conflicts…" (AC-47); zero groups → "No findings to compare", toggle hidden (AC-48).
    - All strings via `useTranslations("multiAgentReview")`; finding text only through `Markdown`/plain text.
  - **Module:** client · **Type:** ui
  - **Skills to use:** frontend-architecture, next-best-practices, react-best-practices, typescript-expert, security
  - **Owned paths:** `client/src/app/multi-agent-review/[id]/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx`
  - **Depends-on:** T1
  - **Risk:** medium
  - **Known gotchas:** `import type` only from `@devdigest/shared`; `FindingCard` must render identically without the new prop (its existing tests must stay green); `useRunEvents` toasts every `error` event — accepted; put no side effects in `queryFn`; `FindingCard` border-colour dev warning is pre-existing, don't fix.
  - **Acceptance:** `cd client && pnpm typecheck && pnpm test` green (incl. existing `FindingCard.test.tsx`, `RunTraceDrawer.test.tsx`); `git diff hw-base -- '**/FindingCard.tsx'` adds only the optional prop + its render; page `/multi-agent-review/<id>` loads on :3100 without a Next 500.

- **T4 [AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-16, AC-17, AC-19, AC-20, AC-21, AC-22, AC-23, AC-30, AC-31] Client: PR picker, Configure run, sidebar entry**
  - **Action:**
    1. `_components/AgentPicker/` (`AgentPicker.tsx`, `index.ts`, `styles.ts`) per `picker-0.png` + lab `RunReviewDropdown` in `components2.jsx`: trigger `Button` "Run Review ▾" (`prReview.runReview.runReview`), popover panel "Pick agents to run" listing **enabled** agents (`useAgents`) with `Checkbox` + `formatEstimate` time (`useMultiAgentEstimates`), all checked on open, **Clear**, primary "Run multi-agent review (N)" disabled at 0 (AC-1, AC-2); no enabled → "No enabled agents" + Configure link, no button (AC-4); "Configure agents…" → `/agents` (AC-5); merged/closed → muted warning (`prReview.runReview.mergedWarning`), still runnable (AC-6); run → `useStartMultiAgentRun` with checked ids → `router.push('/multi-agent-review/' + res.id)` (AC-3). Close on Escape/outside click; keyboard-operable.
    2. `PrDetailHeader.tsx`: replace `RunReviewDropdown` with `AgentPicker` (keep props interface as-is); add "View multi-agent run" link from `useLatestMultiAgentRunForPr(prId)` → `/multi-agent-review/<id>`, not rendered on `null` (AC-7). Delete `_components/RunReviewDropdown/**` (only importer is `PrDetailHeader`, verify with grep first).
    3. `client/src/app/multi-agent-review/page.tsx` (sidebar entry): `useLatestMultiAgentRun()` → `router.replace('/multi-agent-review/<id>')` or `/multi-agent-review/new`; loading state; never calls start (AC-31).
    4. `client/src/app/multi-agent-review/new/page.tsx` + `new/_components/ConfigureRun/**` per designs 28/29/46 and lab `RunConfig`/`PersonaPickCard`: centred ~640 px column; title + subtitle; step 1 PR `SelectInput`/`SearchableSelect` from `usePulls(repoId ?? activeRepo.id)` with `?prId`/`?repoId` preselect (`useSearchParams` inside `<Suspense>`) (AC-22), no PRs → message (AC-20); step 2 **Select all** + card per enabled agent (checkbox, name, description, `formatEstimate`) all selected each open (AC-17, AC-23, AC-16); no PR → "Pick a pull request first…" and button disabled (AC-20, design 29); no enabled agents → "No agents selected…" + Agents link (AC-21, design 46); button "Run multi-agent review (N)" disabled while pending or N=0 → start → navigate (AC-19); total line `formatTotalLine(selected estimates)` (AC-18 display).
    5. `client/src/vendor/ui/nav.ts`: append `{ section: "GLOBAL", items: [{ key: "multi-agent", label: "Multi-Agent Review", icon: "Users", href: "/multi-agent-review" }] }` after SKILLS LAB (AC-30; `activeKeyFor` already maps `/multi-agent`).
  - **Module:** client · **Type:** ui
  - **Skills to use:** frontend-architecture, next-best-practices, react-best-practices, typescript-expert
  - **Owned paths:** `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/**`, `client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/**` (delete), `client/src/app/multi-agent-review/page.tsx`, `client/src/app/multi-agent-review/new/**`, `client/src/vendor/ui/nav.ts`
  - **Depends-on:** T1
  - **Risk:** medium (replaces the only run trigger on the PR page)
  - **Known gotchas:** `import type` only from shared; `useSearchParams` needs a Suspense boundary (CSR bailout); Playwright notes in client INSIGHTS about "Run Review" dropdown become stale — main session records an insight; existing `nav.test.ts` asserts SKILLS LAB order — don't reorder.
  - **Acceptance:** `cd client && pnpm typecheck && pnpm test` green (incl. `src/vendor/ui/nav.test.ts`); `grep -rn RunReviewDropdown client/src` empty; `/multi-agent-review`, `/multi-agent-review/new`, PR page load on :3100 without Next 500.

## Dependency DAG and waves
```mermaid
flowchart LR
  T1[T1 contracts + schema + hooks + i18n] --> MIG{{main: review SQL, db:migrate}}
  MIG --> T2[T2 server]
  T1 --> T3[T3 results UI]
  T1 --> T4[T4 picker / configure / nav]
  T2 --> V[main: verification gates + manual AC-50/51]
  T3 --> V
  T4 --> V
```
- Wave 1: T1 → STOP (migration review + `pnpm db:migrate` by main session, run lab-extraction snippet).
- Wave 2: T2 ‖ T3 ‖ T4 — owned paths disjoint (checked: only T3 touches `FindingCard.tsx`, only T4 touches `PrDetailHeader`/`nav.ts`, only T2 touches server).

## Testing strategy
Implementers write no tests (HW07 rule). Each task self-checks with typecheck + the package's existing suite. Test work for the "observable" hints (grouping unit tests, start/read it-tests, component tests) is a later step owned by the main session / `test-writer`.

## Verification gates (main session)
1. `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test && pnpm verify:l06` (dev servers stopped for `.it.test`).
2. `cd client && pnpm typecheck && pnpm test`.
3. `cd evals && pnpm eval:quality`.
4. Playwright walk, web :3100 / API :3101: PR page picker (all checked, Clear, run) → results Columns (live status, View trace drawer) → Tabs (expand, Accept, Learn disabled tooltip, Turn into eval case) → disagree block + conflicts toggle → sidebar "Multi-Agent Review" → Configure run (estimates, total line, empty states) — compare with designs 28/29/30/31/46/picker-0/conflicts-on.
5. Ownership: `git diff --name-only hw-base...HEAD` ⊆ T1–T4 owned paths + `docs/plans/hw07-multi-agent-review.md`, `specs/multi-agent-review.md`, INSIGHTS appends. Anything under `server/src/modules/ci/**`, `agent-runner/`, `client/src/app/ci/**`, `CiTab/**`, `contracts/eval-ci.ts`, `schema/ci.ts`, `modules/index.ts`, `agents/[id]/page.tsx`, `AgentEditor.tsx`, `contracts/observability.ts` → stop and report.

## Manual verification (main session, not an implementer)
- **AC-50:** demo — 3 agents on one demo PR: live columns, ≥ 1 cross-agent group, a "did not flag" cell, Tabs detail with all four actions; video + screenshots in the PR description.
- **AC-51:** same PR as a 1-agent multi-run and a 3-agent multi-run; table of tokens in/out, cost, wall-clock from persisted `agent_runs`/traces only, both multi-run ids referenced; in PR description + HW07 retro.

## AC → task → test traceability
| AC | Task | Verifying check (later test / gate) |
|---|---|---|
| 1–6 | T4 | AgentPicker component test; Playwright |
| 7 | T4 (+T2 latest-for-PR) | component test both ways; it-test `null` |
| 8, 9, 11 | T2 | start it-tests (rows, 422/404, nothing created) |
| 10 | T1 (column) + T2 (insert) | it-test: multi children linked, `{all:true}` null |
| 12, 13 | T2 | executor unit test (200 ms fake, one throws) |
| 14 | T2 + T3 | it-test unloadable diff; columns failed UI |
| 15 | T2 | 11th call → 429 |
| 16 | T2 (avg) + T4 (display) + T1 (format) | estimates it-test; component |
| 17, 19–23 | T4 | ConfigureRun component tests; designs 28/29/46 |
| 18 | T1 | `formatTotalLine` unit test (3 cases) |
| 24, 27–29, 32–34, 36–38 | T3 | results component tests; designs 30/31 |
| 25 | T2 + T3 | cross-workspace 404 it-test; not-found UI |
| 26 | T2 | read it-test (done/failed/deleted agent) |
| 30, 31 | T4 | `nav.test.ts`; entry-page test (no start call) |
| 35 | T3 (+existing endpoint) | component test; PR page shows same state |
| 39–44 | T2 | `multi-agent-grouping` unit tests; grep no LLM |
| 45–48 | T3 | DisagreeBlock component tests; conflicts-on.png |
| 49 | T2 (+T1 contract) | latest it-tests both ways |
| 50, 51 | main session | manual (above) |

## Risks & mitigations
- D-2 concurrency changes `{all:true}` timing → per-agent body already isolates failures; run `reviews.it.test.ts` with dev servers stopped.
- Migration 0016 collides with B's local 0016 → expected; B regenerates as 0017 on rebase (spec *Merge order*).
- Wave 2 tasks start before T2 endpoints exist → contract + endpoint table above are the interface; UI walk only after T2.
- i18n file frozen after T1 → missing keys reported to main session, added centrally (no parallel edits).
- `useRunEvents` opens one EventSource per running child (≤ 10) → acceptable at the 10-agent cap.
- Grouping O(n²) on ≤ 500 findings → within the 50 ms budget; `ponytail:` comment in code.

## Red-flags check
- [x] Every requirement maps to a task
- [x] Every task header cites AC-IDs; the AC → task → test table covers AC-1…AC-51
- [x] No specification was authored or edited — requirements were taken as input
- [x] Execution mode is recorded and the plan is shaped for it
- [x] Dependencies form a DAG (no cycles)
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths
- [x] Every Acceptance is measurable
- [x] No edits to existing shared contracts without an explicit callout (only `index.ts` export lines, allowed by spec)
