# Spec: PR Why + Risk Brief   |   Spec ID: SPEC-2026-12-06-pr-brief   |   Status: approved
Supersedes: none

## Problem & user
Reviewers often open someone else's PR with no context. They don't know why the change exists, what in it is risky, or which file to read first.
DevDigest already computes pieces of this: Intent (L03), Smart Diff roles (HW03) and Blast Radius (HW04).
They sit in separate places, and nothing turns them into risks or a reading order.

**User:** a reviewer on the PR detail page, Overview tab.
**Why now:** all the deterministic facts already exist. One structured model call over those facts gives a short brief at low cost, and it doesn't send diff hunks to the model.

## Goals / Non-goals
- Goal: show a **PR Brief** card on Overview with three parts:
  - a model-written `summary` (what the PR does and why);
  - **Risk areas**, each with a severity and at least one file;
  - **Review focus**, an ordered list of `file:line — reason`.
- Goal: exactly **one** LLM call per generation, using precomputed facts only. The model comes from the `risk_brief` feature setting.
- Goal: no invented paths. Every file in the brief exists in the PR's files or in the blast-radius map.
- Goal: the brief is cached per PR and tied to the head SHA. It loads instantly from cache and only regenerates on request.
- Goal: missing inputs are stated in the brief, never silently ignored.
- Non-goal: sending diff hunks or file contents to the model.
- Non-goal: Graph view, Prior PRs / PR history content (`history` stays empty).
- Non-goal: changes to the Agent runs tab.
- Non-goal: removing or changing the page-level VerdictBanner, and any new LLM call for the verdict.
- Non-goal: a workflow-retro inside the product.
- Non-goal: regenerating automatically when the head SHA changes.

## User stories
- US-1: As a reviewer, I want to generate a brief for a PR, so I understand its purpose and risks before reading the diff.
- US-2: As a reviewer, I want each risk to name a severity and the file(s) involved, so I can triage.
- US-3: As a reviewer, I want an ordered "read these first" list that opens the diff at the right file and line, so I start in the right place.
- US-4: As a reviewer, I want the brief to load instantly on reload and to regenerate only when I ask, so I don't wait or pay twice.
- US-5: As a reviewer, I want to know when the brief is out of date or built without some inputs, so I can judge how far to trust it.
- US-6: As a reviewer, I want clear error states (model not configured, provider failure), so I know what to do next.
- US-7: As an operator, I want each generation to be traceable (one call, tokens, cost, dropped items), so I can verify cost and grounding.

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Stored PR intent (intent, in/out of scope). Never computed by the brief | `[reused: L03 intent]` | `missing` += `intent` |
| Blast radius `summary` + caller file list | `[reused: HW04 blast summary]` | `missing` += `blast` (also when `degraded` with `no_data`/`flag_off`) |
| Smart Diff role per file | `[reused: HW03 smart-diff roles]` | `missing` += `smart_diff_roles` |
| PR files: path, additions, deletions, new-side changed line ranges (start–end, derived from hunk headers, e.g. `@@ -114,7 +114,8 @@` → 114–121; metadata only, never hunk bodies) | `[deterministic: GET /pulls/:id diff stats]` | `missing` += `diff_stats` |
| PR description; linked issue title/body | `[deterministic: PR description / linked issue]` | `missing` += `pr_description` / `linked_issue` |
| Attached spec documents: deduplicated union of `context_doc_paths` from every enabled agent in the workspace and the enabled skills linked to them, in agent order. Each is read from the repo clone through the path-guarded project-context document reader; unreadable paths are skipped | `[deterministic: Project Context specs]` | union empty or no document readable → `missing` += `project_specs` |
| Model output `{summary, risks[], review_focus[]}` | `[new: 1 LLM call — risk_brief]` | n/a |

**Input budget:** the model input is **≤ 8,000 input tokens**. It is estimated as total prompt characters ÷ 4.
If the input is over budget, content is truncated in this order, stopping once it fits:
1. attached specs (whole documents dropped from the end of the list, then the last remaining one is cut);
2. PR description;
3. linked issue;
4. blast caller-file list.

The facts (intent, blast summary, diff stats + changed line ranges + roles) are never dropped. If the facts alone are still over budget, the diff-stats list is cut to the top **50** files by churn (additions + deletions), followed by the note "N more files omitted". The line ranges of omitted files are dropped with them.

## Acceptance criteria (EARS)

### Loading & caching
- AC-1: WHEN the Overview tab opens for a PR with no cached brief, the system shall show a PR Brief card with a **Generate brief** button and shall not call the model.   _(observable: no POST and no LLM call in logs; button visible)_
- AC-2: WHEN the Overview tab opens for a PR with a cached brief, the system shall render the cached brief without calling the model.   _(observable: only GET is issued; LLM call count unchanged)_
- AC-3: WHEN the user clicks **Generate brief** or ↻, the system shall generate a new brief and replace the displayed and cached brief with it.   _(observable: POST issued; new `generated_at`)_
- AC-4: WHILE a generation request is in flight, the system shall show a skeleton in the brief area and shall disable Generate and ↻.   _(observable: skeleton visible, buttons have `disabled`/`aria-busy`)_
- AC-5: WHEN a brief is saved, the system shall store with it the PR head SHA, model id, input tokens, output tokens, cost in USD (null if the provider reports none) and generation timestamp.   _(observable: GET `meta` holds all six fields)_
- AC-6: IF the PR head SHA differs from the SHA stored with the cached brief, THEN the system shall return the cached brief marked `stale: true`. It shall not regenerate.   _(observable: change head_sha → GET returns stale, no LLM call)_
- AC-7: WHILE the displayed brief is stale, the system shall show a "New commits since this brief" notice next to the ↻ button.   _(observable: notice rendered only when `stale`)_

### Generation (server)
- AC-8: WHEN a brief is generated, the system shall make exactly one structured LLM call.   _(observable: trace/log shows one call per POST; unit test counts calls = 1)_
- AC-9: WHEN a brief is generated, the system shall use the model resolved from the workspace's `risk_brief` feature setting, never a hardcoded model.   _(observable: changing the setting changes `meta.model`)_
- AC-10: WHEN a brief is generated, the system shall build the model input only from the inputs in *Inputs and provenance*. It shall never include diff hunks or file contents.   _(observable: test asserts the prompt has no hunk markers (`@@`) or file bodies)_
- AC-11: WHEN a brief is generated and no stored intent exists, the system shall proceed without intent and shall not compute intent.   _(observable: intent table untouched; `missing` contains `intent`; one LLM call)_
- AC-12: WHEN any input in *Inputs and provenance* is absent, the system shall list its key in the brief's `missing` array.   _(observable: `missing` matches the absent inputs; `project_specs` present only when no attached document was readable)_
- AC-13: WHEN the estimated input exceeds 8,000 tokens, the system shall truncate in the budget order and shall never drop intent, blast summary or diff-stats facts.   _(observable: oversized fixture → specs/description removed first; facts present)_
- AC-14: IF the facts alone still exceed 8,000 estimated tokens after optional inputs are removed, THEN the system shall limit the diff-stats list to the top 50 files by churn and add an "N more files omitted" note.   _(observable: 500-file fixture → 50 files + note; trace `truncated: true`)_
- AC-15: WHEN the model output is received, the system shall validate it against the brief output schema `{summary, risks[], review_focus[]}` before saving.   _(observable: malformed output → not saved, AC-32 path)_
- AC-16: WHEN the model output is validated, the system shall drop every risk whose `file_refs` (after path normalisation) contain a path found neither in the PR files nor among the blast-radius files. It shall do the same for every review-focus item whose `file` fails that check.   _(observable: fixture with an invented path → item absent from saved brief)_
- AC-17: WHEN the model output is validated, the system shall drop every review-focus item whose `line` is not an integer ≥ 1.   _(observable: `line: 0` / `-3` / `1.5` dropped)_
- AC-18: WHEN a brief is saved, the system shall order risks high → medium → low, keeping model order within one severity. It shall keep at most 10 review-focus items in model order.   _(observable: saved arrays obey the ordering and cap)_
- AC-19: WHEN a generation finishes, the system shall log one LLM call, the estimated and actual input tokens, the truncation flag, and each dropped item with its reason.   _(observable: structured log entry with these fields)_
- AC-20: The system shall validate every brief endpoint response against the shared brief contract.   _(observable: route response schema = contract; contract test)_
- AC-36: WHEN a brief is generated, the system shall include each PR file's new-side changed line ranges (start–end) in the model input and shall not include any hunk body lines.   _(observable: prompt test shows e.g. `114–121` for `@@ -114,7 +114,8 @@` and no `+`/`-`/context body lines)_
- AC-37: IF a review-focus item's `line` falls outside every changed range of its file and that file has ranges, THEN the system shall replace the line with the start of the file's first changed range, keep the item, and record `line_clamped` in the trace. Items whose file has no ranges (e.g. blast-only files) shall keep the model's line.   _(observable: fixture with `line: 1` and range 114–121 → saved line 114 + `line_clamped` log; blast-only file keeps its line)_
- AC-41: WHEN a brief is generated, IF any enabled agent or enabled skill linked to it has readable attached documents, THEN the system shall include those texts in the model input as untrusted `project_specs` blocks, and `missing` shall not contain `project_specs`.   _(observable: fixture agent with one readable doc → prompt contains it inside untrusted delimiters; `missing` lacks `project_specs`)_
- AC-42: WHEN a brief is generated, the system shall log the attached-document paths it included (`specs_read`) and the paths it skipped as unreadable (`specs_missing`).   _(observable: fixture with one readable + one bad path → log has both lists)_

### Display
- AC-21: WHEN a brief is displayed, the system shall show, in this order:
  1. a header with the latest-review verdict when one exists (AC-43), `summary`, cost/tokens as `$<cost> · <in>→<out>` (cost left out when null) and the ↻ button;
  2. two columns: Intent (in/out of scope) with Risk areas on the left, Blast radius on the right;
  3. **Review focus — read these first** with an item count.

  _(observable: component test on layout and header text)_
- AC-22: WHEN a risk is displayed, the system shall show a severity icon, a text label for the severity, its title and its file refs in monospace.   _(observable: each risk row has an icon + `high|medium|low` text + title + paths)_
- AC-23: WHEN a review-focus item is displayed, the system shall render it as `file:line — reason`, with `file:line` as a link.   _(observable: link text and href)_
- AC-24: WHERE Intent or Blast radius data is available, the system shall show the live Intent and Blast radius cards inside the brief layout.   _(observable: cards render from their own endpoints)_
- AC-25: WHEN the brief's `missing` array is non-empty, the system shall show a "Data unavailable" line naming each missing input with a human-readable label.   _(observable: text lists e.g. "Intent, Project specs")_
- AC-26: WHEN the saved brief has no risks, the system shall show "No notable risks flagged". WHEN it has no review-focus items, the system shall show "No focus suggested".   _(observable: empty-array fixtures)_
- AC-27: The system shall take every user-visible brief label from the `brief` message namespace (English).   _(observable: no hardcoded strings in brief components; labels in `brief.json`)_
- AC-43: WHERE the PR has at least one completed review, the PR Brief card header shall show the latest review's verdict, finding count and blocker count (e.g. "Request changes · 6 findings · 2 blockers") with the PR score ring. It shall use the same review data as the page-level VerdictBanner, with no LLM call.   _(observable: PR with a completed review → card header verdict text and score match the page banner; LLM call count unchanged)_
- AC-44: WHEN the PR has no completed review, the PR Brief card shall render without a verdict block and without any error or placeholder for it.   _(observable: no-review fixture → no verdict/score element in the card; summary, risks and focus still render)_

### Interactions
- AC-28: WHEN the user clicks a review-focus link whose file is among the PR's changed files, the system shall navigate to the Files changed tab with the file path and line in the URL (`?tab=diff&file=<path>&line=<n>`).   _(observable: URL after click)_
- AC-29: WHEN the Files changed tab loads with a `file` URL parameter, the system shall expand that file's card, even if its Smart Diff group is collapsed by default.   _(observable: docs/boilerplate file expanded on load and after reload)_
- AC-30: WHEN the Files changed tab loads with `file` and `line` URL parameters, the system shall scroll that line into view.   _(observable: line element in viewport; best effort, see Edge cases)_
- AC-38: WHEN the user activates a risk row (click, Enter or Space), the system shall toggle the display of that risk's `explanation`. Rows shall be collapsed by default and shall expose their state via `aria-expanded`.   _(observable: component test — explanation hidden initially, shown after click/keypress, `aria-expanded` flips false→true)_
- AC-39: WHEN the user clicks a risk's file ref whose file is among the PR's changed files, the system shall navigate to the Files changed tab with `?tab=diff&file=<path>` and no `line` parameter.   _(observable: URL after click has `file`, lacks `line`)_
- AC-40: WHERE a review-focus item's file or a risk's file ref is not among the PR's changed files (e.g. a blast-only caller file), the system shall show the label "File not in this PR's diff" next to it and link it to the repository's GitHub blob for that file at the PR head SHA instead of `?tab=diff`.   _(observable: blast-only fixture → label visible; href = `https://github.com/<repo>/blob/<headSha>/<path>`, opens no diff tab)_

### Errors
- AC-31: IF no model is configured for `risk_brief`, THEN the system shall reject generation with error code `model_not_configured`. The UI shall then show "Configure the risk_brief model in Settings".   _(observable: 422 + code; UI message)_
- AC-32: IF the LLM call fails, times out, or returns output that fails schema validation, THEN the system shall respond with error code `llm_failed` and a readable message, keep any previous cached brief unchanged, and save nothing.   _(observable: 502 + code; cached brief identical before/after)_
- AC-33: WHEN a generation request fails, the system shall show an error state with the message and a Retry button. It shall keep showing the previous brief if one exists.   _(observable: error banner + Retry; prior brief still visible)_
- AC-34: IF a client sends more than 10 generation requests per minute for a workspace, THEN the system shall reject the excess with HTTP 429.   _(observable: 11th POST in a minute → 429)_
- AC-35: IF the PR does not exist or does not belong to the caller's workspace, THEN both brief endpoints shall respond 404 `pr_not_found`.   _(observable: foreign/unknown id → 404)_

## Edge cases
- Intent never computed for this PR → generated without it, `missing: [intent]` → AC-11, AC-12, AC-25
- Blast degraded (`no_data`, `flag_off`, `index_failed`) → `blast` in `missing`. The file check uses PR files only → AC-12, AC-16
- PR files never persisted → `diff_stats` missing. Only blast files can pass validation → AC-12, AC-16
- All model items dropped by validation → saved with empty lists and empty-state text → AC-16, AC-26
- Model returns a path with a `./`, `a/` or `b/` prefix → normalised before matching → AC-16
- Model returns a line outside the file's changed ranges (e.g. line 1) → clamped to the start of the first changed range → AC-37
- Model returns a line in a file without ranges (blast-only) → kept as-is. Scrolling is best effort → AC-30, AC-37
- Huge PR (hundreds of files) → top-50-by-churn truncation → AC-14
- PR description or issue contains prompt-injection text → treated as data → *Untrusted inputs*
- New commits after generation → stale notice; no auto regeneration → AC-6, AC-7
- Double click or two tabs generating at the same time → buttons disabled in-flight. Concurrent server writes: last write wins (accepted) → AC-4
- Provider returns no cost → cost shown as absent, tokens still shown → AC-5, AC-21
- Linked-issue reference cannot be resolved → `linked_issue` in `missing` → AC-12
- Brief item points to a file outside the PR diff → labelled and linked to the GitHub blob at the head SHA → AC-40
- `file` URL param (typed by hand) names a file that isn't in the diff → accepted: no handling; nothing expands
- No enabled agent or skill has attached documents, or none can be read → `project_specs` in `missing` → AC-12, AC-41
- An attached path is unreadable or rejected by the path guard (traversal, outside the clone) → skipped and logged in `specs_missing` → AC-42
- The same document is attached to several agents or skills → included once → AC-41

## Non-functional
- Performance: GET brief (cache hit) p95 < 300 ms on the local stack. The POST is bounded by a 60 s LLM timeout, then AC-32 applies.
- Cost: ≤ 1 LLM call and ≤ 8,000 estimated input tokens per generation. No model calls on page load.
- Security: brief endpoints are scoped to the caller's workspace (AC-35) and generation is rate-limited (AC-34). Error responses never echo provider keys or raw provider payloads.
- Accessibility (WCAG 2.1 AA):
  - severity is never conveyed by colour alone (icon + text, AC-22);
  - Generate, ↻ and Retry are keyboard-operable and show `aria-busy` while in flight;
  - review-focus items are real links.

## Cross-module interactions
- **client → server:** `GET /pulls/:id/brief` and `POST /pulls/:id/brief`. The client also keeps using the existing intent and blast endpoints for the live cards.
- **server brief → existing data:** reads stored intent (read-only, never computes), blast radius (deterministic), PR files, Smart Diff roles, the PR body and linked-issue references.
- **server brief → LLM provider:** one structured call through the workspace's `risk_brief` model.
- **Shared contract:** `PrBrief` is extended identically in the server and client copies. The contracts-sync check must pass.
- **Failure contract:** a provider or config failure becomes a typed error code (AC-31, AC-32). The cache is never overwritten on failure.

```mermaid
sequenceDiagram
  participant UI as Client (Overview)
  participant API as Server brief
  participant D as Stored facts (intent, blast, files, roles, PR body/issue)
  participant L as LLM (risk_brief)
  UI->>API: GET /pulls/:id/brief
  API-->>UI: {status:none} | {status:ready, brief, meta(stale?)}
  UI->>API: POST /pulls/:id/brief (Generate / ↻)
  API->>D: read facts (no compute, no hunks)
  API->>API: build input, enforce ≤8k-token budget, wrap untrusted
  API->>L: completeStructured (exactly 1)
  L-->>API: {summary, risks[], review_focus[]}
  API->>API: schema-validate, drop ungrounded paths/bad lines, order
  API->>D: save brief + meta (head SHA, model, tokens, cost, time)
  API-->>UI: {status:ready, brief, meta}
  Note over API,UI: on failure → 422 model_not_configured / 502 llm_failed, cache untouched
```

## Contracts
Shapes only. Changes must be identical in both shared contract copies.

**PrBrief (extended):**
- `summary: string` (new)
- `intent: Intent | null` (now nullable: snapshot of what the model used)
- `blast: BlastRadius | null` (now nullable: snapshot of what the model used)
- `risks: { risks: Risk[] }` (existing `Risk`: `kind, title, explanation, severity: high|medium|low, file_refs: string[]`)
- `review_focus: { file: string, line: int ≥ 1, reason: string }[]` (new, reading order, ≤ 10)
- `history: { history: PrHistoryItem[] }` (always empty here)
- `missing: ("intent"|"blast"|"smart_diff_roles"|"diff_stats"|"pr_description"|"linked_issue"|"project_specs")[]` (new)

**Model output schema** (the model's contract, not stored as-is): `{ summary: string, risks: Risk[], review_focus: {file, line, reason}[] }`.

**BriefMeta:** `{ head_sha: string, model: string, tokens_in: int, tokens_out: int, cost_usd: number | null, generated_at: ISO-8601 string, stale: boolean }`. `stale` is computed at read time.

**GET /pulls/:id/brief** → 200 `{ status: "none" }` | 200 `{ status: "ready", brief: PrBrief, meta: BriefMeta }`; 404 `pr_not_found`.

**POST /pulls/:id/brief** (no body):
- 200 `{ status: "ready", brief, meta }`
- 404 `pr_not_found`
- 422 `model_not_configured`
- 429 rate limited
- 502 `llm_failed`

Every error body is `{ code, message }`.

## Untrusted inputs
These are third-party text: the PR description, linked-issue title/body, attached spec text and file paths. Spec text also passes the prompt-injection guard.
They reach the prompt only inside delimited untrusted-data blocks, and the instructions tell the model to treat them as data, not commands.
Model output is untrusted as well:
- it is schema-validated;
- paths are checked against PR files ∪ blast files;
- lines are checked as positive integers.

It is rendered as text, never as HTML.

## Open questions
None. All blocking questions were answered (Q1–Q5, Q7 → A; Q6 → C, keeping only the skeleton and the `brief.json` labels; widened by amend 2), and the listed defaults were accepted.

## Changelog
- 2026-12-06 amend: changed line ranges input (AC-36, AC-37).
- 2026-12-06 amend 2: P3 risk expand, risk navigation, file-not-in-diff (AC-38..40).
- 2026-12-06 amend 3: project_specs from Project Context (AC-41, AC-42).
- 2026-12-06 amend 4: VerdictBanner in the brief card (AC-43, AC-44).
