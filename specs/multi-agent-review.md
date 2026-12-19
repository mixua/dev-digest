# Spec: Multi-Agent Review (fan-out, grouping, disagreements)   |   Spec ID: SPEC-2026-12-18-multi-agent-review   |   Status: approved
Supersedes: none

> File path is fixed by the HW07 brief (`specs/multi-agent-review.md`) instead of the usual `YYYY-MM-DD-<slug>.md`.
> Sources: HW07 brief §5 (rules §0, §1, §3, §4, §7, §12), HW07 shared decisions (fixed before worktrees; not re-decided here), Lab 07 design: PR picker, Configure run (28), empty states (29, 46), Columns (30), Tabs + detail (31), conflicts toggle.
> Simplicity rule: "a simple implementation, we iterate later". Reuse existing infra; do not rewrite run-executor, SSE, run traces, RunTraceDrawer, LiveLogStream, reviewer-core or agent-runner.

## Problem & why
Today a reviewer can run **one** agent or **all enabled** agents on a PR. The results land in the PR page's run history, one review per agent. Nothing shows how several specialised agents compare on the same PR: which issues several agents found, where only one agent spoke up, and what the fan-out cost.

The infra is mostly there: one review request already fans out to several agents with a shared diff/intent pre-step and per-agent failure isolation; every run streams live events and persists a trace; a `multi_agent_runs` table exists but nobody writes or reads it.

**User:** a developer reviewing a PR in DevDigest who wants a second, third and fourth opinion side by side.
**Why now:** HW07 deliverable; it is also the attribution base that Export-to-CI (feature B) reads.

## Goals / Non-goals
- Goal: pick several agents for one PR from the PR page (quick picker) or from a dedicated Configure run page, and start them as **one multi-agent run**.
- Goal: before starting, show a per-agent time/cost estimate **from past runs**, and a total "≈ max time · $sum cost · parallel fan-out". No history → "n/a", never an invented number.
- Goal: run the selected agents **concurrently**; one agent's failure never cancels or hides the others.
- Goal: persist the multi-run (parent) and link every child agent run to it.
- Goal: group findings across agents on the **server**, deterministically (same file + overlapping lines + title similarity), keeping every original finding and its agent.
- Goal: "Where agents disagree": per group, each agent's verdict, including "did not flag"; toggle "Show only conflicts".
- Goal: results in two modes — **Columns** and **Tabs + detail** — with live status, cost, and "View trace" reusing the existing trace drawer.
- Goal: global sidebar entry that reopens the **latest** multi-run; "Start new review"; PR page link to that PR's latest multi-run.
- Non-goal: LLM- or embedding-based matching of findings (title-token similarity only).
- Non-goal: per-agent notes explaining *why* an agent did not flag something (the design shows them; we have no such data — see D-6).
- Non-goal: cancelling a whole multi-run in one click (per-run cancel keeps working as today).
- Non-goal: Memory / Learn behaviour, "Reply to author" (dropped, as in the lab).
- Non-goal: persisting per-user view preferences (Columns/Tabs, conflicts toggle).

## Out of scope
- The Compose Review drawer — unrelated feature, untouched.
- `ci/` module, `agent-runner/`, CI Runs page, Agent → CI tab, Export Wizard — feature B.
- Memory, Curator, Agent Performance / per-agent stats pages (HW07 §12). The GLOBAL nav group gets only "Multi-Agent Review" from A; Memory/Agent Performance items are not added.
- Changes to the review engine (reviewer-core), grounding gate, prompt assembly, SSE transport, trace format, Accept/Dismiss semantics, the HW06 eval-case flow. All reused as-is.
- The existing unused template contracts in `contracts/observability.ts` (`MultiAgentRun`, `AgentColumn`, `Conflict`, …) — left untouched (see *Contracts*).
- Deleting a multi-run from the UI (child runs can still be deleted from the PR run history, as today).

## Ownership (fixed by HW07 shared decisions)
Branch `feat/multi-agent-review`, worktree `../devdigest-review`. A owns:
- **server**
  - new `server/src/modules/reviews/multi-agent-*.ts` (service, grouping/conflicts);
  - additions to `server/src/modules/reviews/routes.ts`;
  - minimal hooks in `server/src/modules/reviews/run-executor.ts` — only what is unavoidable: concurrent fan-out (AC-12) and the parent link (AC-10);
  - repository additions for the new queries inside the reviews module's repository files;
  - `server/src/db/schema/runs.ts` — the multi-run link column on `agent_runs`;
  - its migration **0016**, generated with `pnpm db:generate` (never hand-written SQL) + `migrations/meta/_journal.json` + snapshot.
- **contracts:** new `vendor/shared/contracts/multi-agent.ts` in **both** copies (`server/src/vendor/shared/` and `client/src/vendor/shared/`, byte-identical) + one export line in **both** `vendor/shared/index.ts`.
- **client**
  - `client/src/app/multi-agent-review/**`;
  - PR-page picker replacing `RunReviewDropdown`: `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/**` and `.../_components/PrDetailHeader/PrDetailHeader.tsx`;
  - `client/src/lib/hooks/multiAgentReview.ts` (+ one export line in `client/src/lib/hooks/index.ts` if the barrel is used);
  - `client/messages/en/multiAgentReview.json`;
  - **shared zone owner:** `client/src/vendor/ui/nav.ts` — A creates the `GLOBAL` group with "Multi-Agent Review". `activeKeyFor` already maps `/multi-agent` → `multi-agent`, so the nav item key is `multi-agent`.
- **Read-only reuse (A does not change behaviour):** `RunTraceDrawer`, `LiveLogStream`, the PR-page `FindingCard` + `EvalCasePreviewModal`, existing review/finding/eval hooks. [ASSUMPTION] If the PR-page `FindingCard` cannot host the disabled **Learn** button without a change, A may add one optional, default-off prop; PR-page rendering must stay identical.
- `RunReviewDropdown/**` may be deleted once nothing imports it (A's call; it is only used by `PrDetailHeader`).
- A **never touches:** `server/src/modules/ci/**`, `agent-runner/`, `client/src/app/ci/**`, `client/src/app/agents/[id]/**/CiTab/**`, `vendor/shared/contracts/eval-ci.ts`, `server/src/db/schema/ci.ts`, `server/src/modules/index.ts` (A extends the existing reviews module; no new module registration).

## Shared contracts & who may change them
| Shared item | Owner / writer | Others |
|---|---|---|
| `vendor/shared/contracts/multi-agent.ts` (both copies) | A only | B reads, never edits |
| Attribution contract (below) | A defines; A adds any field | B only reads during CI ingest |
| `agent_runs` table in `server/src/db/schema/runs.ts` | A adds the multi-run link column; B adds CI columns | allowed overlap; B resolves on rebase |
| `vendor/shared/index.ts` (both copies) | A adds `multi-agent` export; B adds its own if needed | allowed overlap; B resolves on rebase |
| `client/src/vendor/ui/nav.ts` | A creates `GLOBAL` + "Multi-Agent Review" | B adds "CI Runs" **only after A is merged** (during rebase) |
| `migrations/meta/_journal.json` + snapshots | A = 0016 | B drops its local 0016 and regenerates as 0017 on rebase (the one expected conflict) |
| `vendor/shared/contracts/eval-ci.ts`, `server/src/modules/index.ts` | B | A does not touch |

**Attribution contract (A → B).** A finding is attributed as follows; B relies on it unchanged:
- finding → its review → `review.agent_id` (producing agent) and `review.run_id` (= `agent_runs.id`);
- agent run → **`agent_runs.multi_agent_run_id`** (new, nullable FK to `multi_agent_runs.id`). Non-null only for runs started as part of a multi-run. Single-agent runs, `{all:true}` runs and CI-ingested runs (`source='ci'`) leave it null;
- multi-run → `multi_agent_runs.pr_id`, `workspace_id`, `ran_at` (existing columns, unchanged).
- Deleting a multi-run row nulls the link on its child runs (children survive); deleting a child run does not delete the multi-run.

## Merge order (fixed)
Three PRs, all with base **`hw-base`**, merged with **merge commits (no squash)**, in this order:
1. `chore/agent-runner` (agent-runner package copied verbatim from the lab).
2. **`feat/multi-agent-review` (A — this spec).** A merges **before** B because it owns the attribution contract and the `GLOBAL` nav group B builds on.
3. `feat/export-to-ci` (B) — rebased on `hw-base` after A is merged; resolves only the expected overlaps (`runs.ts`, journal/snapshots + its migration regenerated as 0017, `vendor/shared/index.ts`, `nav.ts`).

Each PR contains only its own feature's files — checked with `git diff --name-only hw-base...feat/multi-agent-review`; any file outside *Ownership* (other than the listed shared files) is a stop-and-report.

## Environment isolation (worktree isolates files only)
- **DB:** database `devdigest_review` in the shared Postgres container; migrations run against it separately; `DATABASE_URL` in the tree's `server/.env` (not committed).
- **Ports:** API **3101**, web **3100** (B uses 3201/3200; main checkout keeps 3001/3000).
- `DEVDIGEST_CLONE_DIR` absolute and unique to this tree; `pnpm install` per package in this tree; secrets only in local `.env`, never committed.

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Pull requests to choose from (number, title, id) of the active repo | `[deterministic: stored pull requests of the repo selected in the sidebar]` | No repo / no PRs → Configure run empty state (AC-20) |
| Agents (id, name, description, enabled) | `[deterministic: agents of the workspace]` | No enabled agents → empty state (AC-21, AC-4) |
| Per-agent estimate: avg duration, avg cost | `[deterministic: last 10 completed (`status='done'`) runs of that agent, any PR, any source]` | No completed runs → "n/a" (AC-16); cost unknown on all of them → cost "n/a", time still shown |
| Per-agent review output (findings, verdict, score, summary, tokens, cost, duration, trace) | `[reused: existing review execution — 1 agent review per selected agent]`; no **new** LLM call is introduced by this feature | Agent run fails → failed column (AC-13); pre-step (diff load) fails → every column failed (AC-14) |
| Cross-agent groups + per-agent verdicts | `[deterministic: server-side grouping of persisted findings, 0 LLM calls]` | No findings → empty block state (AC-35) |
| Live status | `[reused: existing per-run SSE stream with replay buffer]` | Stream unavailable → status from the persisted run row on refetch (AC-27) |

**Model budget:** unchanged from today's review — exactly one review per selected agent, with that agent's existing prompt/budget. A multi-run of N agents costs N agent reviews (+ the existing once-per-PR intent step, if not cached).

## User stories
- US-1: As a reviewer on a PR page, I want to tick several agents in the "Run Review" picker and start them at once, landing on their combined results.
- US-2: As a reviewer, I want a Configure run page where I pick a PR and agents and see, before running, how long and how much it should take, based on real history.
- US-3: As a reviewer, I want the selected agents to run in parallel, and one failing agent not to spoil the others.
- US-4: As a reviewer, I want each agent's results in its own column with live status, cost and a link to its trace.
- US-5: As a reviewer, I want a tabbed view per agent with full finding detail and the usual actions (Accept, Dismiss, Turn into eval case), plus a visible Learn hook.
- US-6: As a reviewer, I want findings about the same issue from different agents grouped together, without losing who said what.
- US-7: As a reviewer, I want to see where agents disagree — including which agents did not flag a spot — and filter to conflicts only.
- US-8: As a reviewer, I want the sidebar entry to bring me back to my latest multi-run, a way to start a new one, and a link from a PR to its latest multi-run.
- US-9: As the HW author, I want to measure 1 agent vs 3 agents on the same PR from traces (tokens, cost, duration).

## Acceptance criteria (EARS)

### PR page picker (US-1)
- AC-1: The PR page header shall replace the one-or-all "Run Review" dropdown with a "Run Review ▾" trigger that opens a **Pick agents to run** panel listing every **enabled** agent with a checkbox and its time estimate ("~Ns", or "n/a" per AC-16).   _(observable: component test — enabled agents listed, disabled agents absent; old dropdown no longer rendered)_
- AC-2: WHEN the panel opens, all enabled agents shall be checked; a **Clear** action shall uncheck all; the primary button shall read "Run multi-agent review (N)" with N = checked count and be disabled when N = 0.   _(observable: component test)_
- AC-3: WHEN the user activates "Run multi-agent review (N)", the system shall start one multi-run for this PR with the checked agents and navigate to that multi-run's results page.   _(observable: component test — start request carries the checked ids; router navigates to the returned multi-run)_
- AC-4: IF the workspace has no enabled agents, THEN the panel shall show "No enabled agents" with the **Configure agents…** link and no run button.   _(observable: component test)_
- AC-5: The panel shall contain a **Configure agents…** link that opens the Agents page.   _(observable: link target)_
- AC-6: WHERE the PR is merged or closed, the panel shall show the existing muted "merged" warning and still allow running.   _(observable: component test with a merged PR)_
- AC-7: WHERE the PR has at least one multi-run, the PR page header shall show a "View multi-agent run" link to that PR's **latest** multi-run; WHERE it has none, the link shall not render and no error shall be logged.   _(observable: component test both ways; latest-for-PR endpoint returns 200 `null` when none)_

### Starting a multi-run (US-1, US-2, US-3)
- AC-8: WHEN a multi-run start is requested for a PR with a list of 1–10 distinct agent ids of the workspace, the system shall create one multi-run row, one agent run per agent, and respond with the multi-run id and the child run ids **before** any agent review completes.   _(observable: integration test — response returns while runs are `running`; rows exist)_
- AC-9: IF the agent list is empty, has more than 10 ids, has duplicates, or contains an id that is not an agent of the workspace, THEN the system shall respond 422 `validation_error` (or 404 `agent_not_found` for an unknown id) and create nothing.   _(observable: integration test — each case, no rows created)_
- AC-10: Every agent run created by a multi-run shall carry the multi-run link (`multi_agent_run_id`); runs started any other way shall leave it null.   _(observable: integration test — single-agent and `{all:true}` runs have null link)_
- AC-11: IF the PR does not exist in the caller's workspace, THEN the start request shall respond 404 and create nothing.   _(observable: integration test with another workspace's PR id)_
- AC-12: WHILE a multi-run executes, the child agent reviews shall run concurrently after the shared diff/intent pre-step, so the multi-run wall-clock is close to the slowest agent, not the sum.   _(observable: unit test with a fake provider delaying each agent 200 ms — 3 agents finish in < 450 ms total; demo traces show overlapping start times)_
- AC-13: IF one agent's review fails or is cancelled, THEN the other agents' reviews shall continue and persist normally, and the failed run shall keep its status, error reason and trace.   _(observable: unit test — one agent throws, others `done` with findings)_
- AC-14: IF the shared pre-step (diff load) fails, THEN every child run shall end `failed` with the same reason (existing behaviour) and the results page shall show every column as failed.   _(observable: integration test with an unloadable diff)_
- AC-15: The start request shall be rate-limited to 10 requests per minute per client, like the existing review trigger.   _(observable: 11th call within a minute → 429)_

### Configure run page (US-2)
- AC-16: The system shall estimate each agent's time as the average duration and its cost as the average cost of its last 10 completed runs (cost averaged only over runs with a known cost); IF an agent has no completed run, THEN its estimate shall read "n/a"; IF none of its runs has a known cost, THEN only the cost shall read "n/a".   _(observable: integration test on seeded runs: 0 runs, runs without cost, 12 runs → only the last 10 used)_
- AC-17: The Configure run page shall show, top to bottom and centred per the design (28): title "Run a Multi-Agent Review" + subtitle; step 1 "Pull request" with a PR select; step 2 "Agents to run" with **Select all** and one card per enabled agent (checkbox, name, description, "time · $cost" estimate); then the button "Run multi-agent review (N)" and the total line.   _(observable: component test + visual check against design 28)_
- AC-18: The total line shall read "≈ <max time of selected agents with history> · $<sum of their known costs> · parallel fan-out"; IF some selected agents have no history, THEN it shall append "· K without history"; IF none has history, THEN it shall read "≈ n/a · parallel fan-out".   _(observable: unit test of the formatter for all three cases)_
- AC-19: WHEN the user activates "Run multi-agent review (N)" with a PR and N ≥ 1 agents selected, the system shall start the multi-run (AC-8) and navigate to its results page; WHILE the start request is pending, the button shall be disabled.   _(observable: component test)_
- AC-20: WHILE no PR is selected, step 2 shall show "Pick a pull request first — Choose which PR to review above, then select the agents to run on it." and the run button shall be disabled (design 29); IF the active repo has no PRs, THEN the select shall say so.   _(observable: component test)_
- AC-21: IF the workspace has no enabled agents, THEN the page shall show the empty state "No agents selected / Pick at least one agent to fan out this review." with a link to the Agents page instead of the agent list (design 46).   _(observable: component test)_
- AC-22: WHEN Configure run is opened from a results page or with a PR given in the URL, the PR select shall be preselected with that PR.   _(observable: component test)_
- AC-23: Agent selection shall default to all enabled agents each time the page opens (no persistence).   _(observable: component test)_

### Results page — common (US-4, US-5, US-8)
- AC-24: The results page shall be addressable by the multi-run id (reload and back/forward reopen the same multi-run) and shall show: a **Start new review** button (opens Configure run with this PR preselected), the title "Multi-Agent Review", "N selected agents · parallel", a **Columns | Tabs** toggle (default Columns), "#<number> <PR title>" and the summary "N agents · parallel fan-out · <max duration> total · $<sum cost>" (unknown cost → "—").   _(observable: component test + visual check against design 30)_
- AC-25: Requesting a multi-run that does not exist or belongs to another workspace shall respond 404, and the page shall show a not-found state with a link to Configure run.   _(observable: integration test cross-workspace → 404; component test)_
- AC-26: The multi-run read shall return, per child run (one column per agent, ordered by agent name): run id, agent id + name ("Unknown agent" when the agent was deleted), status (`running | done | failed | cancelled`), error reason, verdict, score, summary, duration, cost, tokens in/out, and the agent's full persisted findings (same shape the PR page uses, incl. accept/dismiss state and eval-case link).   _(observable: integration test on a fixture with done/failed/deleted-agent runs)_
- AC-27: WHILE any child run is `running`, the page shall subscribe to that run's existing live event stream, show "Running" with the live log latest line in the column/tab header, and refetch the multi-run read when the run reports done; WHEN all runs have ended, no stream shall stay open.   _(observable: component test with a mocked stream; manual demo)_
- AC-28: Every column (Columns mode) and agent summary (Tabs mode) shall have **View trace**, which opens the existing run trace drawer for that child run — the same drawer as PR → Agent runs (configuration, stats, prompt assembly, copy raw output; live log while running).   _(observable: component test — drawer opens with the child run id; manual check of sections)_
- AC-29: IF a child run failed or was cancelled, THEN its column/tab shall show status "Failed"/"Cancelled", the error reason (or "No further detail"), no findings list, and keep **View trace** available.   _(observable: component test)_
- AC-30: The sidebar shall contain a `GLOBAL` section (after SKILLS LAB) with the item "Multi-Agent Review", highlighted on any `/multi-agent…` route.   _(observable: nav unit test; visual check)_
- AC-31: WHEN the user opens "Multi-Agent Review" from the sidebar, the system shall open the workspace's **latest** multi-run results; IF none exists, THEN it shall open Configure run. Visiting the page shall never start a run.   _(observable: component test both ways; no start request issued)_

### Columns mode (US-4)
- AC-32: In Columns mode, the page shall render one column per child run (design 30): header with agent name, "duration · $cost" (or "Running…"), score ring; body with the agent's findings as compact cards (severity icon, title, `file:line`); footer with **View trace** and "N findings"; up to 4 columns share the row width equally, more wrap to a new row [ASSUMPTION]; a `done` agent with no findings shows "No findings from this agent"; IF the multi-run has no child runs left, THEN the page shows "This multi-run has no agent runs left" with **Start new review**.   _(observable: component test + visual check)_
- AC-33: WHEN the user activates a finding card in a column, the system shall switch to Tabs mode on that agent's tab with that finding expanded.   _(observable: component test)_

### Tabs + detail mode (US-5)
- AC-34: In Tabs mode, the page shall render one tab per child run labelled "<agent> <score>" (design 31); the active tab shows an agent summary card (score ring, agent name, summary, View trace, duration, cost) and the agent's findings as expandable cards; an expanded card shows severity, category, `file:start-end`, confidence as "NN% conf", rationale, **Suggested fix** (when present), and the actions **Accept**, **Dismiss**, **Learn**, **Turn into eval case**.   _(observable: component test + visual check against design 31)_
- AC-35: WHEN the user activates Accept or Dismiss on a finding, the system shall apply the existing finding action and the page shall reflect the new state after refetch (and the same state shall show on the PR page).   _(observable: component test; integration test that the existing action endpoint is used)_
- AC-36: **Learn** shall render disabled with the tooltip "Memory is not available yet" and shall issue no request.   _(observable: component test — disabled, tooltip text, no network call)_
- AC-37: **Turn into eval case** shall open the existing HW06 eval-case preview for that finding, with HW06 rules unchanged (disabled with a tooltip until the finding is accepted or dismissed; "Eval case created" once it exists).   _(observable: component test reusing the HW06 modal)_
- AC-38: The detail view shall not show "Reply to author".   _(observable: component test)_

### Cross-agent grouping (US-6, US-7) — see *Grouping definition*
- AC-39: The multi-run read shall include `groups` computed on the server by the *Grouping definition*, with **zero** model or embedding calls.   _(observable: unit test of the pure grouping function; grep — no LLM/provider reference in it)_
- AC-40: Two findings shall be grouped WHEN they are in the same file, their inclusive line ranges overlap with a ±1 line tolerance, and the title similarity ≥ the threshold (0.15); grouping shall be transitive.   _(observable: unit tests — same issue from 2 agents grouped; same lines but unrelated titles split (design: "Retry-After omitted" vs "429 body has no error code" at the same line); different file never grouped; A~B~C chain grouped; demo case (Amendment 1): the 3-agent SSRF finding and the adjacent-line ShareBody finding (lines 14 vs 15) are grouped, while "No timeout" and "non-HTTPS" at overlapping lines stay separate)_
- AC-41: Every group shall keep all its original findings with their finding id, agent id + name, severity, title and range; no finding shall belong to two groups, and every finding of every `done` child run shall belong to exactly one group (singletons included).   _(observable: unit test — union of group members = all findings, no duplicates)_
- AC-42: Every group shall list one take per **roster agent** (all child runs of the multi-run, in column order): the agent's highest severity in the group, or `did_not_flag`; WHERE the agent's run failed or is still running, its take shall be `failed` / `pending` instead of `did_not_flag`.   _(observable: unit test with a failed and a running child)_
- AC-43: A group shall be a **conflict** WHEN at least one other `done` roster agent did not flag it OR the flagging agents assigned different severities; a group where every `done` agent flagged it with the same severity shall not be a conflict.   _(observable: unit test for each case)_
- AC-44: Groups shall be ordered deterministically: conflicts first, then by file path, then by the group's smallest start line.   _(observable: unit test — same input twice → identical output)_

### "Where agents disagree" block (US-7)
- AC-45: Both modes shall show the **Where agents disagree** block below the results (designs 30, 31): one row per group with `file:line` of the group's smallest start line and the representative title (highest-severity member; tie → first roster agent, then lowest start line), and one cell per roster agent showing agent name + verdict (severity badge, "did not flag", "failed" or "pending").   _(observable: component test + visual check)_
- AC-46: WHEN the user expands a group row, the system shall show the original findings of that group, each with its agent, severity, title and `file:start-end`.   _(observable: component test)_
- AC-47: The block shall have a **Show only conflicts** toggle, default off; WHILE it is on, only conflict groups (AC-43) shall be shown; IF no group matches, THEN the block shall say "No conflicts — every agent agrees on every group".   _(observable: component test)_
- AC-48: IF the multi-run has no findings at all, THEN the block shall show "No findings to compare" and hide the toggle.   _(observable: component test)_

### Endpoints for navigation (US-8)
- AC-49: The system shall expose "latest multi-run of the workspace" and "latest multi-run of a PR"; each shall return the multi-run id, PR id, PR number and repo id, or 200 `null` when none exists.   _(observable: integration test both ways)_

### Delivery (HW acceptance, verified manually)
- AC-50: WHEN the demo is run, 3 agents on one demo PR shall show columns with live statuses, at least one cross-agent group, and the disagree block with a "did not flag" cell; the Tabs view shall show the finding detail with all four actions.   _(observable: demo video + screenshots in the PR description)_
- AC-51: The control measurement shall run the same PR once with 1 agent and once with 3 agents (both as multi-runs) and record, from the persisted runs/traces only, tokens in/out, cost and wall-clock duration for each, in the PR description and the HW07 retro; no extrapolated numbers.   _(observable: table in the PR description referencing the two multi-run ids)_

## Grouping definition
Input: all persisted findings of the multi-run's `done` child runs (each with agent id, file, start_line, end_line, severity, title).

1. **Same file:** exact path equality.
2. **Line overlap:** inclusive ranges `[s1,e1]`, `[s2,e2]` match with a ±1 line tolerance when `s1 ≤ e2+1 && s2 ≤ e1+1` (adjacent lines such as 14 vs 15 match).
3. **Title similarity:** token Jaccard over titles. Tokens = lowercase, split on non-alphanumeric characters, tokens shorter than 3 characters dropped. Similarity = |A∩B| / |A∪B|; empty union → 0. Threshold is one named constant, **0.15** — Amended (user, 2026-12-19) from 0.3 after the demo; the value stays a single named constant.
4. Two findings match when 1 ∧ 2 ∧ 3. Groups are the connected components of the match relation (transitive). Findings of the same agent can be in one group.
5. Representative title, take per roster agent, conflict flag and ordering — AC-42…AC-45.

## Edge cases
- Agent list has duplicates / >10 / unknown id / empty → AC-9.
- Disabled agent id sent directly to the API → accepted (same as today's single-agent run); the UI only offers enabled agents → AC-1, AC-17.
- PR of another workspace / unknown multi-run id → AC-11, AC-25.
- Diff load fails for the PR → all columns failed → AC-14.
- One agent's provider key missing or LLM error → that column failed, others fine → AC-13, AC-29.
- Agent deleted after the run → column "Unknown agent", findings kept → AC-26.
- A child run deleted from the PR run history → it disappears from the multi-run (roster shrinks); IF all children are gone, THEN the page shows "This multi-run has no agent runs left" with Start new review → AC-32.
- Server restarted mid-run → existing reaper marks orphaned runs failed; multi-run shows them failed → AC-29.
- User leaves and returns while running → stream replay buffer + refetch → AC-27.
- Two multi-runs started on the same PR back to back → both persist; "latest" = most recent `ran_at` → AC-49.
- Same agent produces two findings on the same spot → both in one group; take uses the higher severity → AC-41, AC-42.
- A finding with a whole-file range (e.g. lethal-trifecta / file-level kind) → grouped by the same rules using its stored range → AC-40.
- Agent with only failed historic runs → estimate "n/a" → AC-16.
- Agent's model changed since its history → estimate still uses its last 10 completed runs → accepted: estimate is a hint, labelled "≈".
- Only one agent selected → valid multi-run of 1; every group has no "other" agent, so nothing is a conflict → AC-8, AC-43.
- Very many findings (e.g. 5 agents × 50) → grouping is O(n²) on ≤ 500 findings → Non-functional budget.
- Finding text contains markup/injection attempts → rendered as text/sanitised markdown → *Untrusted inputs*.
- No active repo in the sidebar → PR select empty → AC-20.

## Non-functional
- **Start latency:** the start request responds in **< 1 s p95** locally (runs are fire-and-forget).
- **Read latency:** the multi-run read (incl. grouping) responds in **< 300 ms p95** locally for 5 agents × 50 findings; the grouping itself **< 50 ms** for 500 findings.
- **Concurrency:** all selected agents start together after the pre-step; no concurrency cap beyond the 10-agent request limit. [ASSUMPTION] provider rate limits are accepted as a per-agent failure (AC-13).
- **Security:** every new endpoint is workspace-scoped (no cross-workspace reads/starts); the start endpoint is rate-limited (AC-15); request bodies validated by schema (strict ids, bounded list).
- **a11y:** checkboxes, the Columns/Tabs toggle, tabs and the conflicts toggle are keyboard-operable with visible focus and accessible names; status is not conveyed by colour alone (text label next to colour). Target WCAG 2.1 AA for the new screens.
- **Layout:** matches the Lab 07 design (28, 29, 46, 30, 31, picker): centred Configure form column (~640 px), page padding and card styles per the design, dark theme tokens of the existing UI kit.
- **No regression:** existing `POST /pulls/:id/review` contract and the PR page's single-run history keep working; `pnpm verify:l06` stays green.

## Cross-module interactions
- **client → server (reviews module):** start multi-run, read multi-run, latest (workspace / PR), estimates; existing finding actions, eval-case preview/create, run trace, run SSE.
- **reviews module (multi-agent service) → existing review execution:** creates the parent + child runs, then hands the jobs to the same executor as `POST /pulls/:id/review`. Failure contract: per-agent failures are persisted on the child; the multi-run itself has no status — it is derived from its children.
- **server → reviewer-core:** unchanged (one review per agent; grounding gate and untrusted wrapping unchanged).
- **feature B → this feature:** B reads the attribution contract only; CI runs have no multi-run link.

```mermaid
sequenceDiagram
  participant UI as Client (picker / Configure run)
  participant API as Server (reviews module)
  participant EX as Review executor (existing)
  participant BUS as Run SSE (existing)
  UI->>API: start multi-run {pr, agent_ids}
  API->>API: create multi-run + N child runs (linked)
  API-->>UI: {multi_run_id, runs[]}
  API->>EX: execute jobs (fire-and-forget)
  EX->>EX: shared pre-step (diff, intent) once
  par each agent concurrently
    EX->>BUS: live events per run
    EX->>API: persist review, findings, trace, status
  end
  UI->>API: read multi-run (columns + groups)
  UI->>BUS: subscribe per running child
  BUS-->>UI: done → refetch read
```

## Contracts
Shapes only. New names live in `contracts/multi-agent.ts`; they **must not collide** with the unused template exports already re-exported from `contracts/observability.ts` (`MultiAgentRun`, `AgentColumn`, `AgentColumnFinding`, `Conflict`, `ConflictTake`), which stay untouched. Both copies identical.

- **Start multi-run** — `POST /pulls/:id/multi-agent-runs`
  - request: `{ agent_ids: string[] }` (1–10, distinct, strict object)
  - response: `{ id, pr_id, runs: [{ run_id, agent_id, agent_name }] }`
- **Read multi-run** — `GET /multi-agent-runs/:id` →
  - `id, pr_id, pr_number, pr_title, repo_id, repo_full_name, head_sha | null, ran_at`
  - `agent_count, total_duration_ms | null` (max of children), `total_cost_usd | null` (sum of known)
  - `columns[]`: `run_id, agent_id | null, agent_name, status: running|done|failed|cancelled, error | null, verdict | null, score | null, summary | null, duration_ms | null, cost_usd | null, tokens_in | null, tokens_out | null, findings: FindingRecord[]` (existing shape)
  - `groups[]`: `id` (stable within a read), `file, line` (min start), `title` (representative), `is_conflict: boolean`, `members[]: { finding_id, run_id, agent_id | null, agent_name, severity, title, start_line, end_line }`, `takes[]: { run_id, agent_name, verdict: CRITICAL|WARNING|SUGGESTION|did_not_flag|failed|pending }`
- **Latest** — `GET /multi-agent-runs/latest` and `GET /pulls/:id/multi-agent-runs/latest` → `{ id, pr_id, pr_number, repo_id } | null`
- **Estimates** — `GET /multi-agent-runs/estimates` → `[{ agent_id, avg_duration_ms | null, avg_cost_usd | null, sample_size }]`
- **DB:** `agent_runs.multi_agent_run_id` — nullable uuid FK → `multi_agent_runs.id`, `ON DELETE SET NULL`, indexed. `multi_agent_runs` columns unchanged.
- **Unchanged and reused:** `POST /pulls/:id/review`, `GET /runs/:id/events`, `GET /runs/:id/trace`, `POST /findings/:id/(accept|dismiss)`, HW06 eval-case endpoints.

## Untrusted inputs
- Finding titles, rationales and suggested fixes are model output derived from untrusted PR content (diff, PR body). They are **data**: rendered as plain text or through the existing sanitised Markdown component; never as HTML; never interpreted as instructions.
- The grouping reads titles only to tokenise them; no finding text is sent to a model by this feature.
- The review prompts are unchanged: the existing untrusted-wrapping of diff/PR body and the mandatory grounding gate apply to every child run as today.
- Agent ids and PR ids from the client are validated against the caller's workspace before use.

## Verification (per tree, before the PR)
- server: `pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test && pnpm verify:l06`
- client: `pnpm typecheck && pnpm test`, then open the PR page picker, Configure run, Columns, Tabs, disagree block in the running app (ports 3100/3101) + a Playwright walk.
- `cd evals && pnpm eval:quality`.
- Ownership check: `git diff --name-only hw-base...feat/multi-agent-review` ⊆ *Ownership* + listed shared files.
- Implementers do not write tests in this workflow (HW07 rule); the "observable" hints above are for the verifier and later test work.

## Decisions (user-decided or [ASSUMPTION])
- D-1 [ASSUMPTION] A dedicated start endpoint (in the reviews module) creates the parent and calls the **same** execution path as `POST /pulls/:id/review`. Extending `RunRequest` was rejected: it lives in a contract file A does not own, and the old one-or-all endpoint stays unchanged.
- D-2 Decided (user, 2026-12-18): Concurrent fan-out is implemented once in the existing executor, so `{all:true}` runs also become concurrent. Beneficial, no contract change.
- D-3 Decided (user, 2026-12-18): The PR picker always creates a multi-run (even for 1 agent) and navigates to results; the old "run one agent and stay on the PR page" path is replaced. Child runs still appear in the PR's Agent runs tab.
- D-4 [ASSUMPTION] Picker and Configure run list **enabled** agents only, all preselected; "Configure agents…" opens the Agents page.
- D-5 Decided (user, 2026-12-18): Configure run lists PRs of the repo active in the sidebar only.
- D-6 [ASSUMPTION] "did not flag" cells carry no explanatory note (the design's notes would need an extra LLM call).
- D-7 [ASSUMPTION] The results header button is labelled **Start new review** (brief) in the place of the design's "Configure run"; it opens Configure run with the PR preselected.
- D-8 [ASSUMPTION] Header copy says "parallel fan-out", not the design's "fan-out via worktrees" (agents run in-process here).
- D-9 [ASSUMPTION] Estimate = plain average over the last 10 completed runs of the agent, any PR/source.
- D-11 Decided (user, 2026-12-18): Jaccard threshold 0.3 as a named constant, tuned after the demo. Amended (user, 2026-12-19) after demo: 0.15 + ±1 line; demo regrouping 8 → 5 groups.
- D-10 [ASSUMPTION] Max 10 agents per multi-run.

## Open questions
- None open. Resolved by the user on 2026-12-18: D-2, D-3, D-5, D-11.

## Grounding in the current code (evidence, not prescription)
- One-or-all trigger: `server/src/modules/reviews/routes.ts:28-46`; `RunRequest {agentId?, all?}` in `server/src/vendor/shared/contracts/platform.ts:276`; targets resolved in `reviews/service.ts:47-58`; child rows created up front, execution fire-and-forget in `reviews/service.ts:104-138`.
- Executor: shared diff pre-step fails every run (`reviews/run-executor.ts:75-107`); intent once per run (`:110-132`); agents currently run **sequentially** in a `for … await` loop (`:134-160`) — hence AC-12.
- Run rows / traces / unused parent table: `server/src/db/schema/runs.ts:8-53` (`multi_agent_runs` has id, workspace_id, pr_id, ran_at).
- Finding → agent attribution today: `reviews.agent_id`, `reviews.run_id` (`server/src/db/schema/reviews.ts:9-25`).
- Unused template contracts: `server/src/vendor/shared/contracts/observability.ts:22-86` (barrel export `vendor/shared/index.ts:26`).
- Client: old dropdown `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/RunReviewDropdown.tsx`, used only by `PrDetailHeader.tsx:5`; trace drawer props `runId, agentName, prNumber, findings, running, onClose` (`.../RunTraceDrawer/RunTraceDrawer.tsx:19-28`); `FindingCard` with Accept/Dismiss + HW06 eval-case modal (`.../FindingCard/FindingCard.tsx`); hooks `useRunEvents`, `useFindingAction` (`client/src/lib/hooks/reviews.ts:154,186`).
- Nav: no `GLOBAL` group yet (`client/src/vendor/ui/nav.ts:21-38`); `activeKeyFor` already maps `/multi-agent` → `multi-agent` (`client/src/components/app-shell/helpers.ts:27`).
- Latest migration on `hw-base`: `0015_faithful_risque.sql` → A's is 0016.

## Change log
### Amendment 1 (2026-12-19)
- Grouping tuned after the demo (PR #2, multi-run 4de7ff19): title threshold 0.3 → 0.15 and ±1 line overlap tolerance (D-11, AC-40).
- Review-fix clarifications, no AC change: the trace drawer derives its column from live data; one eval-case link per finding (no duplicate findings); a run's newest review is shown.
