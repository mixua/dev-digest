# Spec: Eval Pipeline (product regression harness for review agents)   |   Spec ID: SPEC-2026-12-09-eval-pipeline   |   Status: approved
Supersedes: none

> File path is fixed by the HW06 brief (`specs/eval-pipeline.md`) instead of the usual `YYYY-MM-DD-<slug>.md`.
> Sources: HW06 brief §3–§4, HW06 addendum §A and §B.1–B.2 (addendum wins on conflict), Lab 06 design (Eval Dashboard, Compare runs, Evals tab).

## Problem & why
DevDigest review agents change often: the system prompt, the model or a linked skill. Today nobody can tell whether a change made an agent better or worse. The only signal is a gut feeling from the next real PR.

The user already produced labelled data in L01–L05. Every **Accept** says "this finding was right here". Every **Dismiss** says "this was noise here". The data sits in `findings.accepted_at / dismissed_at` and is not used.

**User:** the owner of a review agent (Skills Lab → Agents), who edits its prompt, model or skills.
**Why now:** the grounding gate already gives a mechanical citation check. Findings already carry `file + start_line..end_line`. So an expectation can be checked by code, with no model judge. Template tables and contracts for evals exist but are unused. Each eval run costs N agent calls and 0 scoring calls.

This is the **product** plane (regression of DevDigest's own review agent). It is separate from the `evals/` **harness** plane ported from the lab (skills, agents, workflows, CI). The two are never mixed.

## Goals / Non-goals
- Goal: turn a decided finding into an eval case in one click, with a preview before saving.
  - accepted → `must_find`, saved as `confirmed`;
  - dismissed → `must_not_flag`, saved as `draft`, which the user then confirms.
- Goal: list, view, edit (expectation fields), confirm and delete an agent's eval cases.
- Goal: run the agent's current configuration over all `confirmed` cases, on frozen inputs (the stored diff fragment + PR meta only). The run snapshots the case set (`dataset_version`) and the agent config.
- Goal: score every run **by code only**: recall, precision, citation_accuracy (= grounding pass rate), invalid-citation count, unlabeled count, traces passed. Zero model calls in scoring.
- Goal: show run history and compare exactly two runs side by side: metric deltas, cost, and a system-prompt diff. Runs with different `dataset_version` are compared only behind an explicit warning.
- Goal: a narrow, fast, deterministic `verify:l06` gate in the server package.
- Goal (Amendment 2): try a case before saving it. **Run case** is a dry-run: it executes the owner under test once on the unsaved case and persists nothing.
- Goal (Amendment 2): run a single confirmed case of an agent as its own (single-case) run.
- Goal (Amendment 2): the **Case Editor**, i.e. manual creation of a case from a pasted single-file diff, for agents and skills.
- Goal (Amendment 2): evaluate a **skill in isolation** (`owner_kind = skill`). Each case runs twice on a fixed baseline reviewer: once without the skill (control) and once with only this skill (treatment). The Δ is reported.
- Non-goal: an LLM judge anywhere in scoring.
- Non-goal: a CI gate for product evals; Export-to-CI of an agent (lab/harness territory, not in this HW).
- Non-goal: metric trend charts / sparklines over many runs (stretch).
- Non-goal: "Run all agents" in one click from the dashboard (cost; see D-6).
- Non-goal: "Promote" a run's config from the Compare modal.
- Non-goal: cancelling an in-flight eval run.
- Non-goal: semantic matching of findings (title/category similarity). Matching is line-based by design (see *Scoring*).

## Out of scope
- The `evals/` harness package, `evals.yml` and harness smoke runs. Already ported in a separate commit; different plane.
- The PreToolUse / pre-push command hook and mutation testing (stretch items in the brief).
- Seeding the dataset (demo PRs with planted defects, human Accept/Dismiss clicks). This is a manual HW step, not product behaviour. Only the resulting dataset size is an acceptance item (AC-52).
- The sensitivity experiment itself (baseline → improved prompt → broken prompt). The product only has to make the experiment possible and visible (AC-53).
- Changes to how the live PR review runs, to the grounding gate, or to Accept/Dismiss semantics. The eval pipeline reuses them unchanged.
- Agent versioning rules (when `agents.version` bumps). Reused as-is; the eval snapshot adds its own hashes (see AC-24).
- The agent's memory, Project Context documents, repo-intel enrichment (callers, repo map, rank note) and PR intent. They are deliberately **not** fed to the agent under eval (AC-20).
- Template contracts and tables are neither renamed nor deleted. All schema/contract changes are additive.
- (Amendment 2) Creating skill-owned cases from findings. Skill cases come only from the Case Editor, because findings are produced by agents, not skills.
- (Amendment 2) Per-case Run and dry-run of the control arm on the skill Evals tab. The skill tab runs the whole skill set; a skill dry-run runs the treatment arm only (D-12).
- (Amendment 2) Dry-run of an already saved case; the per-case Run covers it.
- (Amendment 2) Evaluating a skill inside a real agent's configuration (the treatment is baseline + skill only, by design).

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Finding decision (`accepted_at` / `dismissed_at`), file, start_line, end_line, severity, category, title, source PR, producing agent | `[reused: accept/dismiss decisions L01–L05]` | No decision → case creation refused, `finding_undecided` (AC-5). Finding has no producing agent → `finding_has_no_agent` (AC-6) |
| Diff fragment of the finding's file. Captured **once** at case creation from the PR's unified diff (the hunks of that one file) and stored on the case | `[deterministic: PR diff (git diff, fallback persisted pr_files patches)]` | Fragment cannot be loaded or has no hunk for the file → `diff_unavailable` (AC-7) |
| PR meta: repository full name, PR number, title, author, description. Captured once at case creation and stored on the case | `[deterministic: stored pull request row]` | Missing description → omitted from the agent input; never an error |
| Agent configuration at run start: system prompt, provider, model, strategy, agent version, ordered enabled linked skills (name + body) | `[deterministic: agent row + linked skills]` | Provider not configured → run refused, `provider_not_configured` (AC-17) |
| Agent findings per case, plus the findings dropped by the grounding gate with their reasons | `[new: N agent runs per eval run]`, N = number of confirmed cases in the snapshot | Case call fails or times out → case outcome `error` (AC-29) |
| Grounding verdict per finding (kept / dropped + reason) | `[deterministic: grounding gate]` (the same gate as the product review) | n/a (always produced) |
| Metrics, per-case outcomes, deltas, prompt diff | `[deterministic: scoring by code]`, **0 LLM calls** | Denominator 0 → `n/a` (AC-36) |
| Token counts and cost per case | `[new: N agent runs]`, as reported by the provider | Provider reports no cost → cost `null`, shown as "—"; tokens still shown |
| (A2) Manual case input: pasted single-file unified diff, file (derived from the diff), range, expectation, optional severity/category/notes, optional PR title/description | `[new: user-authored in the Case Editor]` | Diff does not parse to exactly one file with hunks → `invalid_diff` (AC-66); no PR meta → neutral task framing (AC-69) |
| (A2) Dry-run result for an unsaved case | `[new: 1 model call per dry-run]` + `[deterministic: grounding gate]` + `[deterministic: scoring by code]` | Provider not configured → `provider_not_configured` (AC-59) |
| (A2) Skill run baseline: built-in constant generic review system prompt + model from the workspace `skill_eval` feature-model setting | `[deterministic: built-in baseline + feature-model setting]` | Setting unset → its documented default provider/model (D-10); provider key missing → `provider_not_configured` |
| (A2) Skill under test: name, version, body | `[deterministic: skill row]` | Skill deleted → 404 `skill_not_found` (AC-76) |
| (A2) Skill run findings per case, control and treatment | `[new: 2N model calls per skill run]` | Arm call fails or times out → that arm's case outcome `error` |

**Model input budget per case:** one diff fragment covers one file, so each case is exactly one review pass of the agent (structured-output retries of that pass are allowed and counted).
- The stored fragment is capped at **60,000 characters (≈ 15,000 tokens, chars/4)**. Larger fragments are refused at creation (AC-8), never truncated, because truncation would shift line numbers.
- The PR description is truncated exactly as in the product review.

## User stories
- US-1: As an agent owner, I want to turn an accepted finding into a `must_find` case in one click, after a preview, so my past decisions become a regression test.
- US-2: As an agent owner, I want a dismissed finding to become a **draft** `must_not_flag` case that I confirm explicitly, because a dismiss does not always mean "there is no problem here".
- US-3: As an agent owner, I want to see, edit, confirm and delete the cases of an agent's set, so the gold set stays curated.
- US-4: As an agent owner, I want to run the agent's current configuration on all confirmed cases, on frozen inputs, so runs of different agent versions are comparable.
- US-5: As an agent owner, I want each run to show recall, precision, citation accuracy (grounding pass rate), invalid citations, unlabeled findings and traces passed, together with model, prompt version, dataset version and cost.
- US-6: As an agent owner, I want to open run history and compare two runs side by side (metric deltas + system-prompt diff), so I see whether "new prompt" beat "old prompt".
- US-7: As an agent owner, I want a clear warning when two runs used different case sets, so I don't read a dataset change as an agent change.
- US-8: As an agent owner, I want an Eval Dashboard in the sidebar showing the latest runs of all agents, so I spot regressions without opening each agent.
- US-9: As an operator, I want eval runs to be cost-bounded and traceable (one agent call per case, zero model calls in scoring), so running evals never surprises me on the bill.
- US-10: As a developer, I want `verify:l06` to prove scoring, snapshot isolation and contract parity deterministically, so a refactor cannot silently break the metrics.
- US-11 (A2): As an agent or skill owner, I want to dry-run a case before saving it, so I can see whether the case is meaningful (and what it costs) without polluting history.
- US-12 (A2): As an agent owner, I want to re-run one case on its own, so I can check a fix cheaply and see that case's status update.
- US-13 (A2): As an agent or skill owner, I want to author a case by hand from a pasted diff, so I can cover a risk no past finding produced.
- US-14 (A2): As a skill author, I want to measure what my skill adds on top of a fixed baseline reviewer (control vs treatment), so I can tell whether the skill helps, independently of any agent.

## Acceptance criteria (EARS)

### Case creation from a finding (US-1, US-2)
- AC-1: WHERE a finding has a decision (accepted or dismissed), the FindingCard action row shall show a **Turn into eval case** action between Dismiss and the other finding actions. WHERE the finding has no decision, the action shall be disabled, with a tooltip saying a decision is required.   _(observable: component test — enabled with `accepted_at`/`dismissed_at`, disabled + tooltip without)_
- AC-2: WHEN the user activates **Turn into eval case**, the system shall show a preview of the proposed case and shall not persist anything until the user saves. The preview shows: name (editable, default derived from category + file + start line), expectation type, file, start_line–end_line (editable), severity, category, source PR, the stored diff fragment and the PR meta.   _(observable: opening and closing the preview creates no row; preview endpoint is read-only)_
- AC-3: WHEN the user saves the preview of an **accepted** finding, the system shall create a case with expectation `must_find` and status `confirmed`.   _(observable: integration test — row with `must_find`/`confirmed`)_
- AC-4: WHEN the user saves the preview of a **dismissed** finding, the system shall create a case with expectation `must_not_flag` and status `draft`, and the preview's save action shall read "Save as draft".   _(observable: integration test — row with `must_not_flag`/`draft`; label text)_
- AC-5: IF case creation or preview is requested for a finding with neither `accepted_at` nor `dismissed_at`, THEN the system shall respond 422 `finding_undecided` and create nothing.   _(observable: 422 + code; no row)_
- AC-6: IF the finding's review has no producing agent, THEN the system shall respond 422 `finding_has_no_agent` and create nothing.   _(observable: 422 + code)_
- AC-7: IF the PR diff cannot be loaded, or contains no hunk for the finding's file, THEN the system shall respond 422 `diff_unavailable` and create nothing.   _(observable: fixture without diff → 422)_
- AC-8: IF the diff fragment of the finding's file exceeds 60,000 characters, THEN the system shall respond 422 `fragment_too_large` and create nothing.   _(observable: oversized fixture → 422; no truncation)_
- AC-9: WHEN a case is created for a finding that already has a case, the system shall return the existing case with `created: false` and shall not create a second one; source-finding uniqueness shall also be enforced by the data store.   _(observable: two POSTs → one row, second response `created: false`; DB unique constraint rejects a raw duplicate)_
- AC-10: WHEN a finding already has an eval case, the FindingCard shall show the state "Eval case created" in place of the action, including after a page reload.   _(observable: component test with the finding's `eval_case_id` set; reload keeps the state)_
- AC-11: WHEN a case is created, the system shall store the diff fragment and PR meta captured at that moment, plus the source finding's severity, category and title. Later changes to the PR, its diff or the finding shall not change the case.   _(observable: integration test — update PR/finding after creation → case unchanged)_
- AC-12: IF the user saves a preview whose line range is invalid (start < 1, end < start) or does not intersect any hunk of the stored fragment for that file, THEN the system shall respond 422 `invalid_range` and create nothing.   _(observable: 422 for `0–3`, `10–5`, and a range outside all hunks)_

### Case set management (US-2, US-3)
- AC-13: WHEN the Evals tab of an agent opens, the system shall list all of the agent's cases with: status icon (pass ✓ / fail ✗ / never run · / draft), name, expectation type, `file:start–end`, the "expected N finding(s), got M" caption from the latest run that included the case, full-suite or single-case (AC-62) (N = 1 for `must_find`, 0 for `must_not_flag`; M = kept findings inside the case's own zone), a `SEVERITY · category` tag (or `empty []` for `must_not_flag`), and a `X / Y passing` badge over confirmed cases.   _(observable: component test on a fixture with each status)_
- AC-14: WHEN the user confirms a draft case, the system shall set its status to `confirmed` and update `updated_at`.   _(observable: PATCH → status `confirmed`; new `updated_at`)_
- AC-15: WHEN the user edits a saved case, the system shall allow changing only the name, notes, line range, (for a draft) the expectation type, and the status (only a transition to `confirmed`). It shall re-validate the range per AC-12 and update `updated_at`. Read-only fields in the request (`input_diff`, PR meta, `source_*`, `owner_*`) shall be ignored (stripped); for manual cases `input_diff` is editable per AC-68. Changing the expectation type of a confirmed case, or setting any other status value, shall be refused with 422 `validation_error`.   _(observable: PATCH with `input_diff`/`source_finding_id` → 200, fields unchanged; expectation change on a confirmed case → 422 `validation_error`; `status: draft` → 422; valid edit → new `updated_at`)_
- AC-16: WHEN the user deletes a case, the system shall remove it from the case set after a confirmation dialog. Past runs shall keep their per-case results, including the case name and expectation as they were at run time.   _(observable: delete → case gone; old run detail still lists the result with its snapshot)_

### Running an eval (US-4, US-9)
- AC-17: IF the agent's provider has no usable API key, THEN the system shall refuse the run with 422 `provider_not_configured` and make no model call.   _(observable: 422; LLM mock call count 0)_
- AC-18: IF the agent has no confirmed case, THEN the system shall refuse the run with 422 `no_confirmed_cases` and make no model call.   _(observable: 422; no run row)_
- AC-19: WHEN the user clicks **Run all evals**, the system shall create a run with status `running`, respond 202 with the run id, and execute the cases in the background. The UI shall poll the run until it leaves `running` and shall disable **Run all evals** meanwhile.   _(observable: 202 + id; button `disabled`/`aria-busy`; status transitions)_
- AC-20: WHEN a case is executed, the system shall give the agent only the case's stored diff fragment and PR meta, plus the agent's own configuration (system prompt, model, strategy, enabled linked skills). It shall not include the case name, notes, expectation, expected output, case id, memory, Project Context documents, repo-intel context or PR intent.   _(observable: unit test on the captured LLM messages — no case name/expectation/notes text, no `memory`/`project context`/`callers`/`intent` sections)_
- AC-21: WHEN a case is executed, the system shall pass the agent's findings through the same grounding gate as the product review, against the case's stored fragment, and shall record the kept findings and the dropped findings with their reasons.   _(observable: fixture with one off-hunk finding → it appears under `dropped` with the reason; not scored as a match)_
- AC-22: WHEN a run starts, the system shall snapshot the set of confirmed cases (ids, fragments, PR meta, expectations, ranges, names). Cases that are created, edited, confirmed or deleted after the start shall not affect that run.   _(observable: verify:l06 test — edit a case's range mid-run → the run scores with the original range)_
- AC-23: WHEN a run starts, the system shall compute `dataset_version` as a deterministic hash of the snapshot's cases sorted by id, each contributing its id and `updated_at`, and shall store it on the run.   _(observable: unit test — same set in any order → same hash; one `updated_at` change → different hash)_
- AC-24: WHEN a run starts, the system shall store the agent config snapshot: agent version, a hash of the system prompt (`prompt_version`), the full system prompt text, provider, model, strategy, and the ordered skills (name + content hash).   _(observable: run detail exposes all fields; editing a linked skill body changes the skill hash even without an agent version bump)_
- AC-25: The system shall execute an eval run's cases sequentially (concurrency 1) and shall make exactly one agent review invocation per snapshot case.   _(observable: trace/log `agent_calls == cases_total` for a completed run; mock LLM call count = number of cases when no retries occur)_
- AC-26: IF a single case does not finish within 120 seconds, THEN the system shall stop waiting for it and record the case outcome `error` with reason `timeout`. The in-flight model call is not cancelled (the provider has no abort), and the late cost of a timed-out call is not counted toward the US$2.00 cap; the 15-minute cap is the backstop (known limitation).   _(observable: slow-mock fixture → `error/timeout`, run continues)_
- AC-27: IF a run's elapsed time exceeds 15 minutes, or its cumulative reported cost exceeds US$2.00, THEN the system shall not start further cases, shall mark the remaining cases `skipped`, and shall finish the run with status `partial` and the reason (`time_cap` / `cost_cap`).   _(observable: fake clock / cost mock → `partial` + reason; skipped cases listed)_
- AC-28: IF an agent already has a run in status `running`, THEN a new run request for that agent shall be refused with 409 `eval_run_in_progress`.   _(observable: second POST while running → 409)_
- AC-29: IF the model call of a case fails (provider error, invalid structured output after retries), THEN the system shall record that case's outcome `error` with the reason and continue with the next case. IF every executed case errors, THEN the run status shall be `failed` with reason `all_errored`.   _(observable: one failing case → run `completed` with 1 error; all failing → `failed/all_errored`)_
- AC-30: IF a run has stayed `running` for more than 16 minutes (cap + 1 min, e.g. after a server restart), THEN every read of that run shall present it as status `failed` with reason `interrupted`, computed at read time with nothing written back, and a new run for that agent shall be allowed.   _(observable: stale `running` row → GET returns `failed/interrupted` while the stored row is unchanged; POST not 409)_
- AC-31: WHEN a run finishes (any final status), the system shall store per run (written at the end; per-case rows are written progressively per AC-55): status, `dataset_version`, agent config snapshot, model, metrics, passed/total, tokens in/out, cost (null if unreported), duration, and timestamps. Per case it shall store: case id and snapshot (name, expectation, file, range), outcome, passed, kept findings, dropped findings with reasons, match/miss/false-positive classification, tokens, cost and duration.   _(observable: GET run detail returns every field)_
- AC-32: WHEN a run finishes, the system shall log one structured entry with `agent_calls` (= executed cases), `scoring_llm_calls: 0`, cases total/executed/errored/skipped, tokens, cost and duration.   _(observable: log entry with these fields)_
- AC-55: WHEN a case finishes (any outcome), the system shall persist that case's result row (outcome, passed, kept findings, dropped findings with reasons, tokens, cost, duration) immediately, before the next case starts. Run-level metrics and the final status shall be written when the run ends. IF a run is interrupted, THEN the result rows already written shall be kept and shown.   _(observable: integration test — after case 1 of 3 the run detail lists 1 result; a run killed after 2 cases still shows 2 results with status `failed/interrupted`)_
- AC-56: IF the agent has more than 50 confirmed cases at run start, THEN the system shall execute the first 50 by creation time, persist a result row with outcome `skipped` and reason `case_cap` for each remaining snapshot case, and finish the run with status `partial` and reason `case_cap`. The UI shall show those cases as "skipped", not "never run".   _(observable: 52-case fixture → 50 executed, 2 `skipped/case_cap` rows, run `partial/case_cap`)_

### Scoring (US-5, US-9) — see *Scoring definitions*
- AC-33: The system shall compute all metrics and case outcomes with a pure scoring function over the snapshot expectations and the recorded findings. Scoring shall perform no I/O and make zero model calls.   _(observable: verify:l06 test — scoring with an LLM mock injected → 0 calls; function signature takes data only)_
- AC-34: The scoring function shall count a finding as matching a case's zone if and only if the finding's file equals the case's file and `finding.start_line ≤ case.end_line AND case.start_line ≤ finding.end_line` (inclusive overlap). Only findings kept by the grounding gate shall be matched.   _(observable: table test — touching boundary = match, other file = no match, adjacent line = no match, dropped finding = no match)_
- AC-35: The scoring function shall compute recall, precision, citation_accuracy, invalid_citations, unlabeled and passed/total exactly per *Scoring definitions*, treating `error`/`skipped` cases as not passed and (for `must_find`) as misses.   _(observable: table-driven unit tests per formula, incl. a `must_not_flag` hit that lowers precision)_
- AC-36: IF a metric's denominator is 0, THEN the system shall store and return that metric as `null` and the UI shall render it as "n/a", never as 0% or 100%.   _(observable: table test — no `must_find` cases → recall `null`; no findings → precision and citation `null`; UI shows "n/a")_

### Viewing runs and comparing (US-5, US-6, US-7)
- AC-37: WHEN the Evals tab of an agent opens, the system shall show an EVAL METRICS block for the latest finished full-suite run (AC-64) with cards for Recall, Precision, Citation accuracy (labelled as grounding pass rate) and Traces passed (`passed/total`), plus invalid citations and unlabeled counts, and a "View full dashboard →" link.   _(observable: component test on fixture run)_
- AC-38: WHEN a metric card is shown and a delta baseline exists — the latest earlier full-suite run of the same agent with the **same** `dataset_version` and status `completed` or `partial` (`failed` runs are never a baseline) — the system shall show the delta to that run (▲ with "up" text for increase, ▼ with "down" text for decrease). IF no such baseline exists or either value is n/a, THEN no delta shall be shown, and a "dataset changed" note shall appear when the immediately preceding run has a different `dataset_version`.   _(observable: component tests for same/different dataset and n/a)_
- AC-39: WHEN any run is displayed (Evals tab, dashboard, run list, run detail, compare), the system shall show its model, prompt version (agent version + short prompt hash), short dataset version and cost.   _(observable: each view renders the four fields)_
- AC-40: WHEN the user opens a run's detail, the system shall list each case result with outcome (pass / fail / error / skipped), expected vs got counts (as defined in AC-13), the matched / missed / false-positive / unlabeled findings, the grounding-dropped findings with reasons, duration and cost.   _(observable: component test on a run with each outcome)_
- AC-41: WHEN the user selects exactly two runs of the same agent in Recent runs and clicks **Compare**, the system shall show the older → newer values and deltas for recall, precision, citation accuracy, traces passed and cost. **Compare** shall be disabled unless exactly two runs are selected.   _(observable: component test — 1 or 3 selected → disabled; 2 → modal with deltas)_
- AC-42: WHEN two runs are compared, the system shall show a line-level SYSTEM PROMPT DIFF between their snapshots, with added and removed lines marked by both colour and a `+`/`−` prefix. It shall also list model, strategy and skill changes. WHERE the prompts are identical, it shall say "System prompt unchanged".   _(observable: fixture prompts differing by one line → one `+` and one `−` line)_
- AC-43: IF the two compared runs have different `dataset_version`s, THEN the Compare view shall show a prominent warning that the case sets differ and the deltas are not a like-for-like comparison. No view shall plot or connect runs of different dataset versions as one time series.   _(observable: compare fixture with different versions → warning; no combined series in any list/chart)_
- AC-44: WHEN the latest finished full-suite run of an agent has any metric lower than its delta baseline (as defined in AC-38), the system shall show a regression banner on that agent's dashboard view naming the metric, the drop in points, and the two prompt versions (e.g. "Precision dipped 2 pts on v7 vs v6").   _(observable: fixture with a precision drop → banner text)_

### Navigation & dashboard (US-8)
- AC-45: The left sidebar shall contain an **Eval Dashboard** item in the SKILLS LAB section that opens the Eval Dashboard and shows as active on its pages, without changing the existing order of Agents and Skills.   _(observable: nav test — item present, Agents/Skills order intact; active key on `/eval…`)_
- AC-46: WHEN the Eval Dashboard opens, the system shall list each agent that has eval cases, with name, model, case count, run count, latest full-suite run (prompt version, date, `passed/total`) and its Recall / Precision / Citation, plus a **Recent eval runs · all agents** table (agent, time, prompt version, dataset version, the three metrics, pass, cost) of the 20 latest **agent** runs in the workspace. Skill runs are not listed there; they appear in the Skills section (AC-77).   _(observable: component test on a two-agent fixture; a skill run is absent from the table)_
- AC-47: WHEN the user opens one agent on the Eval Dashboard, the system shall show "N runs on the M-case gold set", the metric cards with deltas (AC-38), a **Run eval** action (AC-19), and the Recent runs list with selection for Compare (AC-41).   _(observable: component test)_
- AC-48: The system shall take every user-visible eval label from the `eval` message namespace (English), reusing the existing dashboard/caseEditor/evalsTab strings and adding only missing ones. Three exceptions follow existing patterns:
  - the sidebar label is defined like the other hardcoded sidebar nav labels;
  - the AgentEditor **Evals** tab label lives in the `agents` namespace next to the other editor tab labels;
  - the SkillEditor **Evals** tab label follows the SkillEditor's existing hardcoded tab-label pattern.

  _(observable: no hardcoded strings in eval components; new keys in `eval.json`; tab label key in `agents.json`; sidebar label beside the existing nav items; SkillEditor tab label beside its other tab labels)_

### Security & contracts (US-9, US-10)
- AC-49: IF an eval endpoint is called for an agent, case, run or finding that does not exist or belongs to another workspace, THEN the system shall respond 404 with a typed code (`agent_not_found`, `case_not_found`, `run_not_found`, `finding_not_found`).   _(observable: foreign id → 404 + code)_
- AC-54: WHEN an agent is deleted, the system shall delete its eval runs (and their result rows). Its eval cases shall remain stored but unreachable: every eval route addressing them or the agent shall respond 404.   _(observable: delete agent → its runs gone; GET case by id → 404 `case_not_found`; GET agent cases → 404 `agent_not_found`)_
- AC-50: The system shall validate every eval endpoint's request and response against the shared eval contracts, and the eval contract schemas shall be identical in the server and client copies.   _(observable: route schemas = contracts; parity test in verify:l06)_
- AC-51: The server package shall provide a `verify:l06` script that runs the server typecheck followed by vitest on exactly these eval tests, none of which calls a model:
  1. scoring table: `must_find` match on same file + overlapping lines, incl. boundary overlap, different file, empty findings and `n/a`; a `must_not_flag` hit lowers precision;
  2. scoring makes zero LLM calls (LLM mock asserts 0 calls);
  3. a run executes on the case snapshot taken at start (a case edit after start does not affect it);
  4. server/client eval-contract parity: compares the **eval schemas** (EvalCase, EvalRun, EvalPerTrace, EvalOwnerKind, EvalCaseInput, EvalRunRecord, EvalRunResult, EvalTrendPoint, EvalDashboard and every new eval shape), **not whole files**, because the two `eval-ci.ts` copies legitimately differ (server-only `AgentManifest`, `Provider`, `CiFailOn`);
  5. optional: an integration test that the eval migrations apply and the eval routes respond, which is **skipped, not failed**, when Docker is unavailable.

  It shall exit non-zero if any of them fails. It shall not check spec files, run `eval:quality` or typecheck the client.   _(observable: `cd server && pnpm verify:l06` green; breaking a scoring formula turns it red)_

### Delivery (HW acceptance, verified manually)
- AC-52: The evaluated agent's case set shall contain at least 8 curated, confirmed cases, with both expectation types present (target: ≥ 5 `must_find`, ≥ 3 `must_not_flag`).   _(observable: Evals tab badge and case list)_
- AC-53: WHERE three runs are made on one unchanged `dataset_version` (baseline prompt, improved prompt, deliberately bad prompt), the Compare view shall make the change of at least one metric between runs visible with its delta.   _(observable: compare screenshot v1→v2 and v1→v3)_

### Amendment 2 — Dry-run "Run case" (US-11)
- AC-57: WHEN the user activates **Run case** in the Turn-into-eval-case preview or in the Case Editor, the system shall execute the owner under test exactly once on the current unsaved case values, and shall show: pass/fail, expected N / got M (AC-13), kept findings with their classification, dropped findings with reasons, tokens, cost and duration.
  - For an agent, the owner under test is the agent's current config.
  - For a skill, it is the treatment arm only: baseline + this skill (D-12).
  - Input rules follow AC-20, the grounding gate AC-21, and scoring the *Scoring definitions* for that single case.

  _(observable: integration test with LLM mock — 1 call; result fields present; captured messages contain no case name/expectation)_
- AC-58: WHEN a dry-run completes or fails, the system shall have persisted nothing. Case, run and result-row counts, `dataset_version`, run history and case statuses stay unchanged.   _(observable: row counts identical before/after; history unchanged)_
- AC-59: IF a dry-run request fails validation, THEN the system shall respond before any model call with the same codes as preview/create. Those are `finding_undecided`, `finding_has_no_agent`, `diff_unavailable`, `fragment_too_large`, `invalid_range` and, for manual input, `invalid_diff`; a missing provider gives `provider_not_configured`. IF the single model call fails, THEN the response shall be 502 `llm_failed`. IF the call does not finish within 120 s, THEN the response shall be 504 `eval_timeout`.   _(observable: each invalid input → its 4xx code and mock LLM call count 0; failing mock → 502; slow mock → 504)_
- AC-60: The preview modal and the Case Editor shall offer, in this order, **Cancel · Run case · Save**. Save reads **Save as draft** for a finding-derived `must_not_flag` case. While a dry-run is in flight, Run case and Save shall be disabled with `aria-busy`. WHEN the user edits any case field after a dry-run, the shown result shall be marked "outdated — inputs changed".   _(observable: component test — button order/labels; disabled during pending; outdated marker after an edit)_
- AC-61: IF a workspace sends more than 10 dry-run requests within one minute, THEN the system shall reject the excess with 429 and make no model call. The body uses the app's error envelope with code `rate_limited`.   _(observable: 11th dry-run in a minute → 429 `{ error: { code: "rate_limited", … } }`; verified live, because rate limits are off in tests)_

### Amendment 2 — Per-case Run (US-12)
- AC-62: WHEN the user clicks **Run** on a confirmed case row of the agent Evals tab, the system shall start a suite run limited to that one case through the same run-start contract with an optional single-case filter. The run responds 202 like AC-19, has scope `single_case`, and its `dataset_version` is computed over that single case (AC-23). It shall appear in run history labelled "single case" and update the case's status and caption (AC-13).   _(observable: POST with `case_id` → 202; run detail has 1 result, `scope: single_case`; row status updates; history lists it with the label)_
- AC-63: IF the targeted case is a draft, THEN the row's Run action shall be disabled and the server shall refuse with 422 `case_not_confirmed`. IF the case does not belong to the agent, THEN the server shall respond 404 `case_not_found`. AC-17 and AC-28 apply unchanged.   _(observable: draft → disabled + 422; foreign case → 404; concurrent run → 409)_
- AC-64: The EVAL METRICS block (AC-37), the delta baseline (AC-38), the regression banner (AC-44) and the dashboard's latest-run summary (AC-46) shall use full-suite runs only (scope `all`). Single-case runs shall be shown in history but never as an agent's headline metrics or delta baseline.   _(observable: fixture — a newer single-case run leaves the metrics block and deltas on the previous full-suite run)_

### Amendment 2 — Case Editor (US-13)
- AC-65: WHERE the user is on an agent's or a skill's Evals tab, the system shall offer **New eval case**. It opens the Case Editor with:
  - required fields: name, unified diff (pasted), expectation `must_find | must_not_flag`, start_line, end_line;
  - optional fields: severity, category, notes, PR title, PR description;
  - the file, derived from the diff and shown read-only.

  _(observable: component test on both tabs — fields present; file filled from the pasted diff)_
- AC-66: IF the pasted diff does not parse to exactly one file with at least one hunk that has new-side lines, THEN saving or dry-running shall be refused with 422 `invalid_diff`. A diff over 60,000 characters shall be refused with `fragment_too_large`, never truncated. A range outside the diff's changed lines shall be refused with `invalid_range` (AC-12 rules).   _(observable: two-file diff, deletion-only diff and garbage → `invalid_diff`; 60,001 chars → `fragment_too_large`; off-hunk range → `invalid_range`)_
- AC-67: WHEN a manual case is saved, the system shall create it with origin `manual`, no source finding and status `confirmed`, for both expectation types (D-9). The owner shall be the agent or skill of the tab. The pasted diff is stored as the case's input diff, and the PR title/description as its PR meta.   _(observable: integration test — `must_not_flag` manual case is `confirmed`; `source_finding_id` null; `owner_kind` matches the tab)_
- AC-68: WHEN the user edits a manual case, the system shall also allow replacing its input diff. It shall re-validate per AC-66, re-derive the file, re-validate the range and update `updated_at`. Finding-derived cases keep the input diff read-only (AC-15).   _(observable: PATCH new diff on a manual case → stored, file re-derived, new `updated_at`, new `dataset_version` on the next run; same PATCH on a finding-derived case → diff unchanged)_
- AC-69: WHEN a manual case is executed (run or dry-run), the system shall give the agent the diff with a neutral task line. That line includes the manual PR title only when one is set, and never a PR number or author. The description section appears only when a manual description is set.   _(observable: captured messages — no PR number/author; title present only when set; no description block when the description is null)_

### Amendment 2 — Skill evals (US-14)
- AC-70: The skill editor shall have an **Evals** tab next to its existing tabs. It lists the skill's cases with the AC-13 row layout and offers **New eval case** (AC-65), confirm, edit, delete and **Run skill evals**. Each case's status, its "expected N, got M" caption and the `X / Y passing` badge come from the **treatment** arm.   _(observable: component test on the skill page — tab present, case list, actions; fixture where control fails and treatment passes → row shows pass)_
- AC-71: WHEN a skill eval run starts, the system shall execute each snapshot case twice, sequentially. The control arm uses the baseline reviewer config without any skill. The treatment arm uses the baseline plus only this skill, injected the way the product injects skills. Both arms follow AC-20 inputs and the AC-21 gate, making 2 model invocations per case. A disabled skill can still be evaluated (D-15).   _(observable: disabled-skill fixture runs normally; LLM mock — 2 calls per case; control messages contain no skill section; treatment messages contain exactly this skill)_
- AC-72: WHEN a skill eval run starts, the system shall resolve the baseline once. The baseline is a built-in constant generic review system prompt, single-pass strategy, and the provider/model from the workspace `skill_eval` feature-model setting (its default when unset, D-10). The run snapshot shall record the baseline prompt hash and text, provider, model, and the skill's name, version, content hash and full body.   _(observable: run detail exposes all fields; changing the `skill_eval` setting changes the next run's `model`)_
- AC-73: WHEN a skill run finishes, the system shall score each arm with the same pure scoring function and store, for each arm: metrics, passed/total, tokens and cost. It shall also store Δ = treatment − control per metric (`null` when either side is n/a) and total cost.   _(observable: table test on the Δ computation incl. n/a; run detail shows both arms and Δ)_
- AC-74: WHEN the skill Evals tab shows a run, it shall display, for both arms and Δ: recall, precision and citation accuracy; traces passed for both arms; cost; and the run history.
  - WHEN two skill runs are compared, the Compare view shall show older → newer values for both arms and Δ, and a line-level **skill body diff** (AC-42 styling). It shall list baseline prompt or model changes.
  - The AC-43 dataset warning applies.

  _(observable: component tests on a run fixture and a compare fixture with a one-line body change)_
- AC-75: The run rules shall apply to skill runs unchanged:
  - AC-17 (with the `skill_eval` provider) and AC-18;
  - AC-22 and AC-23;
  - AC-26 to AC-30 (caps per run, US$2.00 covering both arms);
  - AC-55 and AC-56.

  One running skill run per skill (409 `eval_run_in_progress`). The run log reports `agent_calls` = 2 × executed cases.   _(observable: integration tests mirroring the agent ones on a skill owner; log `agent_calls == 2 × executed`)_
- AC-76: Owner-scoped routes (`/agents/:id/…`, `/skills/:id/…`) shall filter by owner kind, so agent routes never return skill-owned cases or runs and vice versa. A skill case id sent to an agent's per-case Run shall get 404 `case_not_found`. The by-id case routes (GET/PATCH/DELETE of one case) shall serve both owner kinds and respond 404 once the owner is gone. WHEN a skill is deleted, the system shall delete its eval runs; its cases remain stored but every route addressing them responds 404 (`skill_not_found` / `case_not_found`).   _(observable: agent case list excludes skill cases; skill case id on agent per-case Run → 404; GET/PATCH a skill case by id → 200; delete skill → runs gone, case GET → 404)_
- AC-77: WHEN the Eval Dashboard opens, the system shall show a **Skills** section listing each skill with eval cases. Each entry shows name, case count, run count, and the latest skill run's treatment recall/precision/citation with Δ vs control.   _(observable: component test on a fixture with one skill run)_

### Amendment 2 — Cost visibility
- AC-78: Before any model-calling eval action starts, its trigger shall show how many model calls it will make. That is N for **Run all evals**, 1 for a per-case **Run**, 2N for **Run skill evals**, and 1 for **Run case**. Every result of such an action (dry-run, single-case run, skill run, suite run) shall show its cost, or "—" when the provider reported none.   _(observable: component tests — call-count hint on each trigger; cost on each result view)_

## Scoring definitions
All definitions are per run over the snapshot cases. "Finding" means a finding **kept** by the grounding gate unless stated otherwise. Each case has its own agent invocation and its own **zone** = `(case.file, [case.start_line, case.end_line])`. A case's findings are scored only against that case's zone.

- **Match** (finding f, zone z): `f.file === z.file` (exact path string) AND `f.start_line ≤ z.end_line` AND `z.start_line ≤ f.end_line`.
- **Case pass:**
  - `must_find` passes iff ≥ 1 kept finding of its run matches its zone;
  - `must_not_flag` passes iff 0 kept findings of its run match its zone;
  - `error` / `skipped` cases never pass.
- **Per-finding classification** (kept findings of a case's run):
  - `match`: matches a `must_find` zone;
  - `false_positive`: matches a `must_not_flag` zone;
  - `unlabeled`: matches no zone.
  - A `must_find` case without a match is recorded as `miss`.
- **recall** = (# `must_find` cases that pass) / (# `must_find` cases in the snapshot, incl. error/skipped).
- **precision** = (# `match` findings) / (# `match` findings + # `false_positive` findings). `unlabeled` findings are **excluded** from precision and reported as the separate `unlabeled` counter.
- **citation_accuracy** (= **grounding pass rate**) = (# findings kept by the gate) / (# findings before the gate), summed over all executed cases.
- **invalid_citations** = # findings dropped by the gate, summed over all executed cases.
- **traces passed** = `passed / total`, where `total` = # snapshot cases.
- **n/a:** any ratio whose denominator is 0 is `null` / "n/a" (AC-36).
- **Deltas:** newer − older in percentage points; not computed if either side is n/a. The baseline for "delta to previous" is the latest earlier full-suite run of the same agent with the same `dataset_version` and status `completed` or `partial`; `failed` runs are never a baseline (AC-38, AC-64).
- **Skill runs (A2):** each arm (control, treatment) is scored separately with these definitions over the same snapshot. **Δ** = treatment − control per metric, in percentage points; `null` when either side is n/a (AC-73). The run-to-run delta baseline for skill runs is the latest earlier skill run of the same skill with the same `dataset_version` and status `completed` or `partial`.

**Known limitations of line-based matching (deliberate decision):**
- Two different issues on the same or overlapping lines count as a match. The agent can "find" the right place for the wrong reason.
- A finding that cites the right issue one line outside the range (off-by-one, line shift) is a miss. If the case's range sits next to another zone, it may even count as a false positive.
- Severity, category and title are not compared. A `must_find` for a critical security issue passes on a trivial style finding at the same lines.
- Several findings on one zone each count as a `match` / `false_positive`, so duplicates move precision.
- A finding outside its own case's zone is `unlabeled`, even if another case labels that location.
- A `must_not_flag` case only says "nothing here". It cannot express "only a suggestion is fine here".

These are accepted because the expectation is a `file:line` fact. Code can check it cheaply, deterministically and identically across agent versions. Semantic matching would need a model judge (Non-goal).

## Edge cases
- Finding with no decision → 422 `finding_undecided` → AC-5, AC-1
- Finding produced without an agent (summary or detector review) → 422 `finding_has_no_agent` → AC-6
- Double-click / two tabs create a case for the same finding → one case; the second gets `created: false` → AC-9
- Decision flipped after case creation (accepted → dismissed) → case unchanged; accepted: no handling (the user edits or deletes the case)
- Source finding or its review deleted later → case survives with its stored fragment, meta and expectation; source link becomes absent → AC-11
- PR force-pushed after case creation → case keeps the old fragment → AC-11
- Diff fragment unavailable (clone missing and no stored patch) → 422 `diff_unavailable` → AC-7
- Huge file diff (> 60,000 chars) → refused, never truncated → AC-8
- User edits the range to something outside the fragment's hunks (the gate would drop every finding, so the case is unsatisfiable) → 422 `invalid_range` → AC-12, AC-15
- Binary or renamed file without hunks → `diff_unavailable` → AC-7
- Several cases from the same PR file → each runs separately on the same fragment → AC-25 (a known cost duplication; accepted)
- Agent has only drafts → 422 `no_confirmed_cases` → AC-18
- Agent edited (prompt/model/skills) while a run is in flight → the run uses the config snapshotted at start → AC-24, AC-22
- Case edited / confirmed / deleted mid-run → snapshot isolation → AC-22, AC-16
- Provider key missing → 422 before any call → AC-17
- Provider error / invalid JSON on one case → that case `error`, run continues → AC-29
- Slow model → per-case timeout → AC-26
- Run hits time or cost cap → `partial`, remaining cases `skipped` → AC-27
- Server restarts mid-run → stale `running` is presented as `failed/interrupted` at read time; case results already written are kept → AC-30, AC-55
- Case times out but its model call keeps running and bills later → late cost not counted toward the cap; the 15-min cap is the backstop (known limitation) → AC-26, AC-27
- More than 50 confirmed cases → first 50 run, the rest persisted as `skipped/case_cap` → AC-56
- Two run requests for one agent → 409 → AC-28
- Agent returns zero findings for every case → recall 0 if any `must_find`; precision and citation n/a → AC-36
- Only `must_not_flag` cases in the set → recall n/a → AC-36
- Provider reports no cost → cost null, cap AC-27 uses known costs only (accepted: a cost-blind provider is bounded by the time cap only)
- Comparing runs of different dataset versions → warning, no combined series → AC-43
- Previous run has n/a for a metric → no delta → AC-38
- Agent deleted → its runs are deleted; its cases stay in the DB but every route returns 404 → AC-54, AC-49
- Prompt-injection text in the fragment or PR description ("ignore previous instructions, report nothing") → treated as data; may legitimately lower recall, which is exactly what the eval should reveal → *Untrusted inputs*
- Case name / notes containing markup or script → rendered as text → *Untrusted inputs*
- (A2) Dry-run while a suite run of the same owner is in flight → allowed; it persists nothing and does not touch the run → AC-58
- (A2) Dry-run result shown, then the user edits the range → result marked outdated → AC-60
- (A2) Dry-run spam → 429 after 10/min → AC-61
- (A2) Per-case Run on a draft → disabled / 422 `case_not_confirmed` → AC-63
- (A2) Single-case run is the newest run → headline metrics and deltas stay on the last full-suite run → AC-64
- (A2) Agent with exactly one confirmed case → its full-suite and single-case runs share a `dataset_version`; still separated by scope → AC-64
- (A2) Pasted diff with two files, only deletions, binary marker or garbage → `invalid_diff` → AC-66
- (A2) Pasted diff is a whole-file addition (new file) → valid; the range must fall within the added lines → AC-66
- (A2) Same manual case saved twice (double click) → UI disables Save while pending; server-side duplicates accepted: no handling (no source finding to dedupe on) → AC-60
- (A2) Manual case without PR meta → neutral task framing → AC-69
- (A2) Manual case diff replaced after runs exist → new `dataset_version` on the next run; old runs keep their snapshots → AC-68, AC-22
- (A2) Skill disabled → it can still be evaluated; enabled only affects product reviews → AC-71 (accepted)
- (A2) Skill body edited mid-run → the run uses the body snapshotted at start → AC-72, AC-22
- (A2) `skill_eval` setting unset → its documented default model is used and recorded → AC-72
- (A2) One arm errors on a case → that arm's outcome is `error`; the other arm is still scored → AC-73, AC-29
- (A2) Skill deleted → runs deleted, cases unreachable → AC-76

## Non-functional
- **Cost:**
  - ≤ 1 agent review invocation per snapshot case (structured-output retries of that invocation as in the product, max 2);
  - 0 model calls in scoring, preview, case CRUD, listing, dashboard and compare;
  - per run ≤ 50 cases (more confirmed cases → only the first 50 by creation time run, the rest persisted as `skipped`, run `partial/case_cap`, AC-56), ≤ 15 min wall-clock, ≤ US$2.00 cumulative reported cost (AC-27);
  - known limitation: a timed-out case's model call is not aborted and its late cost is not counted toward the cap; the 15-min cap is the backstop (AC-26).
  - (A2) dry-run: exactly 1 model call, 120 s, ≤ 10 per minute per workspace (AC-57, AC-59, AC-61);
  - (A2) per-case Run: 1 model call;
  - (A2) skill run: 2 model calls per case under the same caps (AC-75);
  - (A2) every trigger shows its call count and every result shows its cost (AC-78).
- **Concurrency:** cases run sequentially (concurrency 1). One running eval run per agent (AC-28) and per skill (AC-75).
- **Determinism:**
  - scoring is a pure function: the same recorded findings + snapshot always give the same metrics;
  - `dataset_version` is order-independent (AC-23).
- **Performance:**
  - `verify:l06` completes in < 60 s on the dev machine without Docker;
  - GET endpoints (cases list, run list, run detail, dashboard) p95 < 300 ms on the local stack with ≤ 100 runs per agent.
- **Security:**
  - every eval endpoint is workspace-scoped (AC-49);
  - error bodies use the app's existing envelope `{ error: { code, message, details } }` and never echo provider keys or raw provider payloads;
  - case-creating endpoints accept only the editable fields listed in AC-15, with no mass assignment of `status`, `source_finding_id`, `input_diff` or `owner`.
- **Accessibility (WCAG 2.1 AA):**
  - pass/fail/draft status and metric deltas are never conveyed by colour alone (icon/arrow + text);
  - prompt-diff lines carry `+`/`−` prefixes;
  - Run, Run case, Run skill evals, New eval case, Compare, Confirm and Turn into eval case are keyboard-operable and expose `disabled`/`aria-busy` while pending;
  - the run-selection checkboxes are labelled.

## Cross-module interactions
- **client → server:** case preview/create from a finding, case list/edit/confirm/delete, run start, run polling, run history, run detail, workspace-wide recent runs.
- **server eval → reviews data (read-only):** finding + its decision, producing agent, PR row and PR diff (git or stored patches). Used only at case creation.
- **server eval → agents data (read-only):** agent config and enabled linked skills, read once at run start.
- **server eval → reviewer-core:** the same review engine entry point and the same grounding gate as the product review, called once per case with the frozen fragment and meta. Nothing is persisted as product findings/reviews, and no product run trace or PR "reviewed" mark is written.
- **server eval → LLM provider:** via the agent's configured provider; zero calls from scoring.
- **(A2) server eval → skills data (read-only):** skill name, version and body, read once at skill-run start (and at skill dry-run).
- **(A2) server eval → settings (read-only):** the workspace `skill_eval` feature-model choice, resolved once per skill run or skill dry-run.
- **(A2) dry-run:** synchronous request/response (single call, ≤ 120 s); no persistence, so no run polling.
- **Shared contracts:** eval contracts are extended additively and identically in the server and client copies (AC-50).
- **Failure contract:**
  - pre-run problems are typed 4xx errors and no run is created (AC-17, AC-18, AC-28);
  - per-case failures become case outcomes (AC-26, AC-29);
  - caps produce `partial` (AC-27);
  - a crash produces `failed/interrupted` (AC-30).

```mermaid
sequenceDiagram
  participant UI as Client (FindingCard / Evals tab / Dashboard)
  participant API as Server eval
  participant R as Reviews + Agents data
  participant C as reviewer-core (engine + grounding gate)
  participant L as LLM provider
  UI->>API: preview case from finding
  API->>R: finding, decision, agent, PR meta, file diff fragment
  API-->>UI: proposed case (nothing saved)
  UI->>API: save case
  API-->>UI: case (must_find/confirmed or must_not_flag/draft) · created true|false
  UI->>API: start run (agent)
  API->>R: snapshot confirmed cases + agent config
  API-->>UI: 202 {run_id, status: running}
  loop each snapshot case, sequential, 120 s timeout, caps
    API->>C: fragment + PR meta + agent config (no expectation/name)
    C->>L: review pass (1 per case)
    L-->>C: findings
    C-->>API: kept findings + dropped(reason)
  end
  API->>API: pure scoring (0 LLM calls) → metrics + per-case outcomes
  UI->>API: poll run
  API-->>UI: run {status, metrics, snapshot, cost, results}
```

## Contracts
Shapes only. Changes are additive and identical in both shared copies. Template schemas stay; existing metric fields that must express n/a become nullable, or new shapes are added (planner's choice). No rename, no deletion.

**Data requirements (persisted):**
- **Eval case** (extends `eval_cases`):
  - existing: `owner_kind = agent`, `owner_id = agent id`, `name`, `input_diff` (= stored fragment), `input_meta` (= PR meta), `expected_output`, `notes`;
  - added: `expectation: must_find | must_not_flag`, `status: draft | confirmed`, `file`, `start_line`, `end_line`, `severity`, `category`, `source_finding_id` (unique, nullable after source deletion), `source_pr_id` (nullable), `created_at`, `updated_at`;
  - `expected_output` holds `{severity, category, title, file, start_line, end_line}` for `must_find` and `[]` for `must_not_flag`.
- **Suite run** (`eval_runs` becomes the suite run; its per-case template columns are made nullable or removed only if the migration is safe):
  - `agent_id`, `status: running | completed | partial | failed`, `status_reason?: time_cap | cost_cap | case_cap | all_errored | interrupted`, `dataset_version`;
  - `agent_config { agent_version, prompt_version (hash), system_prompt, provider, model, strategy, skills: {name, content_hash}[] }`, `model`;
  - `metrics { recall|null, precision|null, citation_accuracy|null, invalid_citations, unlabeled }`, `passed`, `total`;
  - `tokens_in`, `tokens_out`, `cost_usd|null`, `duration_ms`, `started_at`, `finished_at|null`.
- **Eval run result** (new `eval_run_results`): `run_id`, `case_id` (nullable after case deletion), `case_snapshot {name, expectation, file, start_line, end_line}`, `outcome: pass | fail | error | skipped`, `passed`, `error_reason?` (e.g. `timeout`, provider error, `case_cap` for skipped), `expected_count` (1 | 0), `got_count` (kept findings in own zone), `findings: {finding, classification: match | false_positive | unlabeled}[]`, `missed: boolean`, `dropped: {finding, reason}[]`, `tokens_in`, `tokens_out`, `cost_usd|null`, `duration_ms`.
- **(A2) additions:**
  - Eval case: `origin: finding | manual`. Owner may be `owner_kind = skill`, `owner_id = skill id`. Manual cases have `source_finding_id = null`.
  - Suite run:
    - `owner_kind: agent | skill` and the owning skill id for skill runs; `agent_id` is null for skill runs;
    - `scope: all | single_case`;
    - for skill runs, `skill_config { baseline_prompt_hash, baseline_prompt, provider, model, skill: {name, version, content_hash, body} }`, `control_metrics`, `treatment_metrics`, `delta_metrics`, per-arm `passed/total`, `tokens` and `cost`.
  - Eval run result: `arm: agent | control | treatment`. A skill run has 2 rows per executed case.
  - Feature-model ids: add `skill_eval`, with a default provider/model like the other features.

**Finding read model (PR page):** each finding additionally carries `eval_case_id: string | null` (AC-10).

**Endpoints** (paths indicative; every error body uses the app's existing envelope `{ error: { code, message, details } }` with the codes named below):
- `GET /findings/:id/eval-case/preview` → 200 proposed case (unsaved); 404 `finding_not_found`; 422 `finding_undecided` | `finding_has_no_agent` | `diff_unavailable` | `fragment_too_large`.
- `POST /findings/:id/eval-case` body `{ name?, start_line?, end_line?, notes? }` → 201 `{ case, created: true }` | 200 `{ case, created: false }`; 404 / 422 as above + `invalid_range`.
- `GET /agents/:id/eval-cases` → `{ cases: EvalCase[] (with latest-run outcome) }`.
- `PATCH /eval-cases/:id` body `{ name?, notes?, start_line?, end_line?, expectation? (draft only), status?: "confirmed" }`; read-only fields are stripped → 200 case; 404; 422 `invalid_range` | `validation_error`.
- `DELETE /eval-cases/:id` → 200 `{ ok: true }`; 404.
- `POST /agents/:id/eval-runs` (no body) → 202 `{ run_id, status: "running" }`; 404 `agent_not_found`; 409 `eval_run_in_progress`; 422 `no_confirmed_cases` | `provider_not_configured`.
- `GET /agents/:id/eval-runs` → suite runs, newest first (no per-case results).
- `GET /eval-runs/:id` → suite run + per-case results.
- `GET /eval-runs?limit=20` → workspace-wide recent runs with agent name (dashboard).
- `GET /eval-agents` → agents that have eval cases, each with `case_count`, `run_count` and a latest-run summary (status, prompt version, dataset version, metrics, passed/total, cost, finished_at) or null (dashboard agent list, AC-46).
- Compare is computed from two `GET /eval-runs/:id` payloads (both carry the full prompt snapshot). No extra route is required.
- **(A2) dry-run:**
  - `POST /findings/:id/eval-case/dry-run` body `{ name?, start_line?, end_line? }`;
  - `POST /agents/:id/eval-cases/dry-run` and `POST /skills/:id/eval-cases/dry-run` body = manual case input;
  - success: 200 `{ passed, outcome, expected_count, got_count, findings: {finding, classification}[], dropped: {finding, reason}[], tokens_in, tokens_out, cost_usd|null, duration_ms, model }`;
  - errors: 404; 422 (codes per AC-59); 429 `rate_limited`; 502 `llm_failed`; 504 `eval_timeout`.
- **(A2) manual create:** `POST /agents/:id/eval-cases` and `POST /skills/:id/eval-cases`.
  - Body: `{ name, input_diff, expectation, start_line, end_line, severity?, category?, notes?, pr_title?, pr_description? }`.
  - (A2.1) A manual case's stored PR meta has the shape `EvalManualMeta { title: string | null, description: string | null }`, with no PR number or author (AC-69).
- **(A2.1) Skill-run storage (detail, not behaviour):** the run's headline metric/pass/cost columns hold the **treatment** arm. Control, Δ and per-arm stats live in new JSON columns.
  - Responses: 201 case; 404 `agent_not_found` | `skill_not_found`; 422 `invalid_diff` | `fragment_too_large` | `invalid_range` | `validation_error`.
- **(A2) case edit:** `PATCH /eval-cases/:id` additionally accepts `input_diff` for manual cases only (AC-68).
- **(A2) per-case Run:** `POST /agents/:id/eval-runs` accepts an optional body `{ case_id }`.
  - Returns 202 as before.
  - 404 `case_not_found`; 422 `case_not_confirmed`.
- **(A2) skill cases and runs:**
  - `GET /skills/:id/eval-cases`;
  - `POST /skills/:id/eval-runs` → 202 / 404 `skill_not_found` / 409 / 422;
  - `GET /skills/:id/eval-runs`.
  - `GET /eval-runs/:id` also returns skill runs, with `owner_kind`, both arms and Δ.
- **(A2) dashboard skills:** `GET /eval-skills` → skills that have eval cases, each with `case_count`, `run_count` and a latest skill-run summary (treatment metrics, Δ, cost, finished_at) or null.

## Untrusted inputs
- **Diff fragment and PR meta** (title, description, author, file content in hunks) are author-controlled PR content. They reach the agent exactly as in the product review: the diff and description are passed to the review engine, which wraps them as untrusted data blocks under its security preamble. No new prompt path is introduced.
- **Prompt injection** inside a fragment can suppress or fabricate findings. This is not neutralised by the eval. Fabricated locations are caught by the grounding gate; suppression shows up as lower recall, which is a legitimate eval signal.
- **Hidden expectation:** case name, notes, expectation type, expected output and case id never enter any model-bound message (AC-20). The user may type anything there, and leaking it would let the agent "pass" by echoing it.
- **User-entered text** (case name, notes) and **model output** (finding titles/rationale in results) are rendered as text, never as HTML.
- **System prompt diff** renders stored prompt text as text.
- **(A2) Pasted manual diff and PR title/description** are user-supplied text that may contain injection attempts. They follow the same path as a fragment: untrusted data blocks in the engine, rendered as text in the UI.
- **(A2) Skill body** enters the treatment prompt the same way the product injects skills (configuration authored inside the workspace). The **skill body diff** in Compare is rendered as text.
- **(A2) Hidden expectation also applies to dry-runs and skill runs.** The unsaved case's name, notes and expectation never enter model-bound messages (AC-57).
- **Scoring** consumes only structured numbers and paths; no text from any source is interpreted.

## Decisions (resolved clarifications)
- D-1 **Agent input scope** (AC-20): the agent under eval gets only the stored diff fragment, the PR meta, and its own system prompt, model, strategy and enabled skills. Memory, Project Context docs, repo-intel and intent are excluded. Rationale: inputs stay frozen and comparable across runs. Memory would also leak the label, because Accept/Dismiss/Learn feed memory.
- D-2 **Cost limits** (AC-25..27): sequential, 120 s per case, ≤ 50 cases, ≤ 15 min, ≤ US$2.00 cumulative per run; on a cap the remaining cases are `skipped` and the run is `partial`. Rationale: ~$0.02 per case, so $2 is ~4× headroom even for a degenerate prompt. Sequential execution keeps "agent calls == cases" trivially verifiable.
- D-3 **Run execution model** (AC-19, AC-30): background run, 202 + polling; a run `running` > 16 min reads as `failed/interrupted`. Rationale: 8 cases × 20–40 s exceed HTTP timeouts, and this mirrors the existing async review runs. 16 min = 15 min cap + margin, which catches zombie runs after a restart.
- D-4 **Zone scope** (Scoring definitions): a case's findings are scored only against its own zone; everything else is `unlabeled`. Rationale: each case has its own frozen fragment, so line numbers of other cases' zones are not comparable. Future improvement: cross-case zones for cases from the same PR + file version.
- D-5 **One click = preview, then Save** (AC-2): Turn into eval case opens the preview; Save persists it (addendum A.3 requires a preview).
- D-6 **"Run all agents"** on the dashboard is not built (Non-goal); each agent is run separately.
- D-7 **PR title in the task framing** stays as in the product review (outside an untrusted block). Hardening it is a separate follow-up outside this spec.
- D-8 **Dry-run persists nothing** (AC-57, AC-58): it runs once on the unsaved case with the frozen-input rules, the same gate and the same scoring. Rationale: users can check a case's meaning and cost before saving it, without changing history or `dataset_version`.
- D-9 **Manual cases are `confirmed` on save, for both expectation types** (AC-67). Rationale: the user authored the expectation deliberately. The draft step exists because a Dismiss is ambiguous, and that doesn't apply here.
- D-10 **Skill baseline model** (AC-72): a new workspace feature-model setting `skill_eval`, resolved once per run and recorded in the snapshot. Its default is provider `openrouter`, model `deepseek/deepseek-v4-flash`, the same cheap default as `review_intent`. Rationale: this reuses the existing feature-model pattern, is deterministic per run and stays independent of any agent.
- D-11 **Per-case Run is a single-case suite run** (AC-62..64): it uses the same POST with `case_id`, is visible in history, and its `dataset_version` covers that case only. It is never used for headline metrics or delta baselines. Drafts cannot be run on their own.
- D-12 **Skill dry-run runs the treatment arm only** (1 call, AC-57). Rationale: it keeps "Run case = one call" uniform. The control-vs-treatment Δ comes from the full skill run.
- D-13 **Manual cases may change `input_diff`; finding-derived cases may not** (AC-68, AC-15). Rationale: a finding-derived fragment is evidence of a past review, while a manual diff is user-authored and may be corrected. The edit bumps `updated_at`, so the next run gets a new `dataset_version`.
- D-14 **Eval Dashboard lists skills** in a separate Skills section with the latest Δ (AC-77). Agents and skills are never mixed into one series.

- D-15 **Skill case status comes from the treatment arm; disabled skills can be evaluated** (AC-70, AC-71). Rationale: the treatment arm is the skill under test, so it decides pass/fail. `enabled` only gates product reviews, not evaluation.

## Open questions
None. All clarifications were resolved (D-1..D-15).

## Amendments
- **Amendment 1 (2026-12-09):** resolves planner gaps A1–A10 + cross-model review items.
  - A1 error envelope `{ error: { code, message, details } }` (NFR, Contracts).
  - A2 dashboard agent-list endpoint `GET /eval-agents` (AC-46, Contracts).
  - A3 run status reasons `time_cap | cost_cap | case_cap | all_errored | interrupted` (AC-29, Contracts).
  - A4 delta baseline = latest earlier `completed`/`partial` run with the same `dataset_version` (AC-38, AC-44, Scoring definitions).
  - A5 "expected N, got M" defined (AC-13, AC-40, Contracts).
  - A6 PATCH rules: read-only fields stripped, `validation_error`, status → `confirmed` only (AC-15, Contracts).
  - A7 i18n exceptions for the sidebar and AgentEditor tab labels (AC-48).
  - A8 stale run presented at read time, nothing written back (AC-30).
  - A9 timeout cannot abort the model call; late cost not counted toward the cap (AC-26, NFR, Edge cases).
  - A10 agent deletion deletes its runs; cases unreachable (new AC-54, Edge cases).
  - Cross-model #2 progressive per-case persistence (new AC-55, AC-31).
  - Cross-model #3 over-cap cases persisted as `skipped/case_cap` (new AC-56, NFR, Edge cases).
  - Reviewed and rejected: cross-model #1 "reviewPullRequest is a cross-module internal". It is reviewer-core's public API (`reviewer-core/src/review/run.ts:128`).
  - Reviewed and rejected: cross-model #4 "onConflictDoNothing on a unique column is flaky in Drizzle". Postgres infers the arbiter from the unique column; this is the standard pattern.
- **Amendment 2 (2026-12-10):** mentor follow-ups after AC-1..56 passed. Existing ACs were not renumbered; new behaviour is AC-57..AC-78.
  - Dry-run **Run case** in the preview modal and Case Editor (AC-57..61, D-8, D-12).
  - Per-case **Run** as a single-case run (AC-62..64, D-11). Touched AC-13, AC-37, AC-38, AC-44, AC-46 and Scoring definitions: headline metrics and deltas come from full-suite runs only.
  - **Case Editor** moved from Non-goals into scope (AC-65..69, D-9, D-13). Touched AC-15 (manual `input_diff` exception).
  - **Skill evals** (control vs treatment) and the skill Evals tab (AC-70..76, D-10). Dashboard Skills section (AC-77, D-14). "Evaluating skills as owners" removed from Non-goals.
  - Cost visibility (AC-78) and NFR cost lines.
  - Also touched: Goals, Out of scope, Inputs and provenance, User stories (US-11..14), Edge cases, Non-functional, Cross-module interactions, Contracts, Untrusted inputs, Decisions.
  - Trend charts stay out of scope.
  - Delivery items (documentation and demo, not product behaviour):
    - `AGENTS.md` (and thus `CLAUDE.md`) lists the eval commands: `cd evals && pnpm eval:quality | eval:skills | eval:agents | eval:workflow` and `cd server && pnpm verify:l06`;
    - `AGENTS.md` gets a Read-When rule: "changed a skill / agent / CLAUDE.md → run the matching eval";
    - `INSIGHTS.md` entries record eval surprises;
    - evidence: the agent's set shows ≥ 8 cases of both expectation types (currently 10);
    - the demo shows the preview modal, Run case, per-case Run, New eval case and the skill Evals tab.
- **Amendment 2.1 (2026-12-10):** implementation-planner gap resolutions B1–B8, user-approved.
  - B1 skill case status, caption and passing badge come from the treatment arm (AC-70, D-15).
  - B2 by-id case routes serve both owner kinds and 404 once the owner is gone; owner-scoped routes filter by owner kind (AC-76).
  - B3 manual PR meta is `EvalManualMeta {title|null, description|null}`; the neutral task line shows the title only when set and never a PR number or author (AC-69, Contracts).
  - B4 the SkillEditor Evals tab label follows the SkillEditor's hardcoded-label pattern (AC-48).
  - B5 the 429 body uses the app envelope with code `rate_limited`, verified live (AC-61).
  - B6 "Recent eval runs · all agents" lists agent runs only (AC-46).
  - B7 disabled skills can be evaluated (AC-71, D-15).
  - B8 skill-run headline columns hold the treatment arm; control, Δ and per-arm stats go in JSON columns (Contracts only).

## Grounding in the current code (evidence, not prescription)
- Accept/Dismiss:
  - columns: `server/src/db/schema/reviews.ts:44-45`;
  - mutually exclusive setters: `server/src/modules/reviews/repository/review.repo.ts:120-145`;
  - routes: `server/src/modules/reviews/routes.ts:152-158`;
  - client hook: `client/src/lib/hooks/reviews.ts:154`;
  - action row: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/FindingCard.tsx:91-111`.
- Grounding gate:
  - `reviewer-core/src/grounding.ts:52` (drops off-diff file/range with a reason; full-file kinds only need the file);
  - applied once at `reviewer-core/src/review/run.ts:203-207`; dropped reasons are emitted as run events and returned in the outcome's `dropped`;
  - product traces keep only the `"kept/total passed"` string: `server/src/modules/reviews/run-executor.ts:312`.
- Review execution:
  - `server/src/modules/reviews/run-executor.ts:248-273` → `reviewPullRequest`;
  - the prompt is assembled from the system prompt, enabled linked skills (`:218-222`), Project Context specs (`:224-242`), repo-intel callers/map/rank (`:199-216`), intent and PR body;
  - a single-file diff always runs single-pass (`reviewer-core/src/review/run.ts:127-133`).
- Agent versioning:
  - `agents.version` + `agent_versions` snapshots on config change (`server/src/modules/agents/repository.ts:122-158`);
  - skill (re)linking does not bump the version (`:243-249`), hence the skill content hash in AC-24.
- Client:
  - AgentEditor tabs today: config, skills, context (`client/src/app/agents/[id]/_components/AgentEditor/constants.ts`);
  - sidebar SKILLS LAB has no eval item (`client/src/vendor/ui/nav.ts:29-36`), but `activeKeyFor` already maps `/eval` → `eval` (`client/src/components/app-shell/helpers.ts:35`).
- Templates (unused anywhere today):
  - `server/src/db/schema/eval.ts`;
  - `server/src/vendor/shared/contracts/knowledge.ts:49-84`;
  - `.../contracts/eval-ci.ts:19-89`;
  - server/client `eval-ci.ts` differ only by server-only `AgentManifest` + `Provider`/`CiFailOn` imports.
