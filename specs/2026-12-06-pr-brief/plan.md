# Implementation Plan: PR Why + Risk Brief

## Overview
Add a cached, head-SHA-tied **PR Brief** (summary, risk areas, review focus) on the Overview tab, generated
by exactly one structured `risk_brief` LLM call over precomputed facts (stored intent, blast radius, PR
files + Smart Diff roles, PR body, linked issue). Review-focus items deep-link into Files changed.
Source: `specs/2026-12-06-pr-brief/spec.md` (approved, AC-1..AC-35).

## Execution mode
multi-agent (parallel) — recommended (assumed, confirm): 3 lanes (server-pure, client-brief, client-diff)
run concurrently after the contract; owned paths are disjoint.

## Requirements (verified)
- R-cache: AC-1..AC-7 · R-gen: AC-8..AC-20 · R-ui: AC-21..AC-27 · R-nav: AC-28..AC-30 · R-err: AC-31..AC-35.
- Every AC maps to a task below (see the AC column in the DAG table).

## Open questions & recommendations
- Q1 Error body shape: spec says `{code, message}`; the app envelope is `{error:{code,message}}` (`server/src/app.ts:130`, parsed by `client/src/lib/api.ts` → `ApiError.code`). → default: keep the existing envelope, codes as spec'd.
- Q2 `model_not_configured`: `resolveFeatureModel` always falls back to the registry default (`risk_brief` → openai/gpt-4.1), so "not configured" can only mean "the provider key is missing". → default: map `ConfigError` thrown by `container.llm(provider)` to 422 `model_not_configured`.
- Q3 AC-34 says "per workspace"; `@fastify/rate-limit` keys by IP and is **disabled under NODE_ENV=test** (`app.ts:109`). Local-first has one workspace. → default: per-route `{max:10,timeWindow:'1 minute'}` (same as intent recompute); verify live with curl, not vitest.
- Q4 AC-1 says Overview makes no model call; the existing `IntentCard` uses `GET /pulls/:id/intent`, which **lazily computes intent (LLM)**. The brief itself never computes intent (AC-11). → default: accept (existing behaviour, out of scope); flag in the PR description.
- Rec1 Model output schema: `review_focus[].line` must be `z.number()` (not `int().min(1)`) and paths plain strings, so bad lines and paths are **dropped** by the validator (AC-16/17). A strict schema would fail the whole call → `llm_failed` (AC-15/32).
- Rec2 Pass `maxRetries: 0` to `completeStructured`. Its built-in re-prompt-on-error is a second LLM call and would break AC-8.
- Rec3 Cross-module access:
  - Blast: call `new BlastService(container).getPrBlastRadius()`. It is the blast module's public application service (container-only ctor, no LLM). Re-implementing it would need blast's internal `mapper.ts`.
  - Intent: read storage only, via `container.reviewRepo.getIntent`.
  - Smart Diff roles: move the pure `classifyFile` + `SMART_DIFF_RULES` to `modules/_shared/smart-diff-classify.ts`, leaving re-exports in the old paths. This follows the `latest-reviews` precedent in server/INSIGHTS.md.
- Rec4 No migration: `pr_brief(pr_id PK, json jsonb)` already exists and has no other writer. Store `{brief, meta}` in `json`. It has no `workspace_id`, so always run the `getPull(workspaceId, prId)` guard before reading it (INSIGHTS 2026-12-06).
- Rec5 Linked issue: intent's `parseReferences` is internal to the intent module. Use a 1-regex `parseLinkedIssue(body)` (`#N` / `issues/N`) in the brief domain, plus a best-effort `container.github().getIssue`.

## Affected modules & contracts
- server: new module `server/src/modules/brief/` (input.ts, validate.ts, repository.ts, service.ts, routes.ts) + 1 line in `modules/index.ts`; small move of the Smart Diff classifier into `_shared`.
- client: new `hooks/brief.ts`, a PrBriefCard in OverviewTab, labels in `messages/en/brief.json`, and Files-changed deep-link (DiffTab + diff-viewer).
- Contracts (**explicit callout: edits an existing shared contract**). Changes to `PrBrief` in BOTH `server|client/src/vendor/shared/contracts/brief.ts`:
  - add `summary`, `review_focus`, `missing`;
  - make `intent` and `blast` nullable.
  - Only consumer: `client/src/lib/types.ts` (type re-export), so nothing breaks.

## Architecture changes
- Domain (pure, no I/O): `brief/input.ts` (facts → messages, budget, `missing`), `brief/validate.ts` (normalise/ground/order/cap).
- Infrastructure: `brief/repository.ts` (Drizzle get/upsert on `t.prBrief`).
- Application: `brief/service.ts` `BriefService(container, logger?, store = new BriefRepository(container.db))`.
- Presentation: `brief/routes.ts` thin handlers, zod response = contract.
- Client: `"use client"` card; only `import type` from `@devdigest/shared`.

## DAG
| Task | Lane | Depends-on | ACs | Named tests |
|---|---|---|---|---|
| T1 contract | server+client | none | 20 (shape), 5 (meta shape) | `shared-contracts-sync.test.ts` › *server and client brief.ts are identical*; `contracts.test.ts` › *brief contract* |
| T2 input builder | server-pure | T1 | 10, 12, 13, 14 | `brief-input.test.ts` |
| T3 post-validator | server-pure | T1 | 16, 17, 18 | `brief-validate.test.ts` |
| T4 service + cache | server | T2, T3 | 5, 6, 8, 9, 11, 15, 19, 31, 32, 35 | `brief-service.test.ts` |
| T5 routes | server | T4 | 2, 3, 20, 31, 32, 34, 35 | `brief.it.test.ts` + live curl |
| T6 Overview UI | client-brief | T1 | 1, 2, 3, 4, 7, 21–27, 28 (link), 31, 33 | `PrBriefCard.test.tsx` |
| T7 diff deep-link | client-diff | none | 29, 30 | `DiffTab.test.tsx` (extended) |

Parallel: {T1, T7} → {T2, T3, T6, T7} → T4 → T5. T6 builds against the contract and is verified live once T5 is in.

## Phased tasks (checklist)

### Phase 1 — Contract
- [ ] **T1 contract [AC-5, AC-20]**: `summary` + `review_focus` + `missing` + nullable `intent`/`blast` in both brief.ts. Add `BriefMissingInput`, `ReviewFocusItem` (`line: int ≥ 1`, `.max(10)` array), `BriefModelOutput` (loose `line: z.number()`, Rec1), `BriefMeta`, `BriefResponse` (discriminatedUnion on `status`: `none` | `ready`) → AC-5, AC-20 → `test_contract_parity`.
  - Module/Type: server+client / core · Skills: zod, typescript-expert
  - Owned: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`, `server/test/contracts.test.ts`
  - Risk: medium (shared contract) · Gotchas:
    - copies must be byte-identical (`cmp` them);
    - AI edits can swap ASCII quotes for curly ones (TS1127), so check `git diff`.
  - Acceptance:
    - `cmp` of the two files succeeds;
    - `cd server && pnpm exec vitest run test/shared-contracts-sync.test.ts test/contracts.test.ts` passes: the new case parses a valid `BriefResponse` and rejects `review_focus[].line = 0`;
    - `pnpm typecheck` passes in both server and client.

### Phase 2 — Pure domain + client (parallel)
- [ ] **T2 input builder [AC-10, AC-12, AC-13, AC-14]**: `buildBriefInput(facts) → { messages, estTokens, truncated, missing, omittedFiles }`.
  - Facts: `intent | null`, `blast | null`, `files[{path, additions, deletions, role}]`, `prBody`, `issue`, `specs: null`.
  - Est. tokens = total prompt chars ÷ 4; budget 8,000.
  - Drop order: specs → description → issue → blast caller list.
  - Then top-50 by churn, with the note "N more files omitted".
  - Untrusted text goes through `wrapUntrusted` (`server/src/platform/prompt.ts`).
  - `parseLinkedIssue(body)` lives here too.
  - → AC-10, AC-12, AC-13, AC-14 → `test_input_no_hunks`, `test_missing_keys`, `test_budget_order`, `test_top50_truncation`.
  - Module/Type: server / backend (domain) · Skills: onion-architecture, typescript-expert, security
  - Owned: `server/src/modules/brief/input.ts`, `server/test/brief-input.test.ts`
  - Risk: medium · Gotchas:
    - blast counts as missing when `degraded` with `no_data`/`flag_off`/`index_failed` (spec edge case);
    - `project_specs` is always missing;
    - no file contents or hunks ever reach the prompt.
  - Acceptance: `pnpm exec vitest run test/brief-input.test.ts` green. Cases:
    - the prompt has no `@@`;
    - an oversized fixture loses specs/description first while the facts stay;
    - a 500-file fixture yields 50 files + note and `truncated: true`;
    - `missing` matches the absent inputs.
- [ ] **T3 post-validator [AC-16, AC-17, AC-18]**: `groundBrief(output, allowed: Set<string>) → { risks, review_focus, dropped[{kind, reason, item}] }`.
  - `normalizePath` strips `./`, `a/`, `b/`.
  - Drop a risk if any `file_refs` path ∉ allowed; drop a focus item if its `file` ∉ allowed or `line` is not an integer ≥ 1.
  - Stable sort risks high→medium→low; cap focus at 10, keeping model order.
  - → AC-16, AC-17, AC-18 → `test_drops_invented_path`, `test_normalizes_prefixes`, `test_drops_bad_lines` (0, -3, 1.5), `test_order_and_cap`.
  - Module/Type: server / backend (domain) · Skills: typescript-expert, zod
  - Owned: `server/src/modules/brief/validate.ts`, `server/test/brief-validate.test.ts`
  - Risk: low · Gotchas: `allowed` = PR files ∪ blast caller files (blast missing → PR files only).
  - Acceptance: `pnpm exec vitest run test/brief-validate.test.ts` green.
- [ ] **T6 Overview UI [AC-1, AC-2, AC-3, AC-4, AC-7, AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-31, AC-33]**:
  - `useBrief(prId)` → `["brief", prId]`. `useGenerateBrief(prId)` → `setQueryData` on success; keep the previous data on error.
  - `PrBriefCard` states:
    - none → Generate button;
    - in flight → skeleton, buttons `disabled` + `aria-busy`;
    - ready: header with summary and `$<cost> · <in>→<out>` (cost omitted when null), ↻, and the stale notice;
    - error: banner + Retry, previous brief kept; `model_not_configured` → Settings text.
  - Two-column layout: left = existing `IntentCard` + Risk areas (icon + severity text + title + mono file refs); right = existing `BlastRadiusCard`.
  - Then **Review focus — read these first (n)**: `next/link` to `?tab=diff&file=<enc>&line=<n>`, built from `usePathname()`.
  - Then the "Data unavailable" line and the empty states.
  - → AC-1..4, AC-7, AC-21..27, AC-28 (href), AC-31, AC-33 → `test_none_shows_generate`, `test_inflight_skeleton_busy`, `test_ready_layout_header`, `test_risk_icon_text`, `test_focus_link_href`, `test_stale_notice`, `test_missing_line`, `test_empty_states`, `test_error_retry_keeps_prior`.
  - Module/Type: client / ui · Skills: frontend-architecture, react-best-practices, next-best-practices, react-testing-library
  - Owned: `client/src/lib/hooks/brief.ts`, `client/src/lib/hooks/index.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/{OverviewTab.tsx,PrBriefCard.tsx,PrBriefCard.test.tsx,styles.ts}`, `client/messages/en/brief.json`
  - Risk: medium · Gotchas:
    - **`import type` only** from `@devdigest/shared`: a runtime value import 500s in Next (client INSIGHTS). Severity ordering and labels stay local.
    - Colors: `--crit`, `--ok`, `--text-muted`.
    - A missing i18n key renders the raw key.
    - Model text renders as text, never HTML.
  - Acceptance:
    - `cd client && pnpm typecheck && pnpm exec vitest run PrBriefCard` green;
    - `grep -n '"[A-Z][a-z]' PrBriefCard.tsx` finds no hardcoded labels;
    - live: the Overview page loads with no 500 (after T5).
- [ ] **T7 diff deep-link [AC-29, AC-30]**:
  - DiffTab reads `file`/`line` via `useSearchParams` and passes `focusFile`/`focusLine` to `DiffViewer`.
  - `DiffGroup` starts open when it contains `focusFile`, even in `COLLAPSED_ROLES`.
  - `FileCard` starts open when `path === focusFile`.
  - The matching `CodeLine` (new-side line number) gets `id`/`data-line` and is `scrollIntoView({block:'center'})` in an effect (best effort).
  - → AC-29, AC-30 → `test_deeplink_expands_collapsed_group_file`, `test_deeplink_scrolls_line`.
  - Module/Type: client / ui · Skills: react-best-practices, react-testing-library
  - Owned: `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/{DiffTab.tsx,DiffTab.test.tsx}`, `client/src/components/diff-viewer/{DiffViewer,DiffGroup,FileCard,CodeLine}/*.tsx`
  - Risk: medium · Gotchas:
    - jsdom has no `scrollIntoView`, so stub `Element.prototype.scrollIntoView = vi.fn()`;
    - a `file` that isn't in the diff gets no handling (spec).
  - Acceptance: `pnpm exec vitest run DiffTab` green; live: `?tab=diff&file=<docs file>&line=N` expands the file and scrolls to the line after a reload.

### Phase 3 — Service + cache
- [ ] **T4 service + cache [AC-5, AC-6, AC-8, AC-9, AC-11, AC-15, AC-19, AC-31, AC-32, AC-35]**: `BriefService.get(ws, prId)` and `BriefService.generate(ws, prId)`.
  - Both start with the `getPull` guard → `AppError('pr_not_found', …, 404)`.
  - `get` returns `{status:'none'}` or `{status:'ready', brief, meta: {...stored, stale: stored.head_sha !== pull.headSha}}`, with no LLM call.
  - `generate` reads, never computes:
    - `reviewRepo.getIntent`;
    - `BlastService` (try/catch → `null`);
    - `reviewRepo.getPrFiles` + `classifyFile`;
    - `pull.body`;
    - best-effort `github().getIssue`.
  - Then `buildBriefInput`, then `resolveFeatureModel(container, ws, 'risk_brief')`.
  - `container.llm(provider)`: a `ConfigError` → `AppError('model_not_configured', …, 422)`.
  - **One** `completeStructured({schema: BriefModelOutput, maxRetries: 0, timeoutMs: 60_000})`. Any throw → `AppError('llm_failed', <safe msg>, 502)`, nothing saved.
  - Then `groundBrief`, `PrBrief.parse`, `store.upsert({brief, meta})`.
  - One `logger.info` entry: `{llmCalls: 1, estTokens, tokensIn, tokensOut, truncated, dropped}`.
  - Also move `classifyFile` + `SMART_DIFF_RULES` → `_shared/smart-diff-classify.ts` and re-export from the old paths (Rec3).
  - → AC-5, AC-6, AC-8, AC-9, AC-11, AC-15, AC-19, AC-31, AC-32, AC-35 → `test_one_llm_call`, `test_cache_hit_no_llm`, `test_stale_no_regen`, `test_uses_risk_brief_model`, `test_no_intent_no_compute`, `test_llm_failed_keeps_cache`, `test_malformed_output_llm_failed`, `test_model_not_configured`, `test_pr_not_found`.
  - Module/Type: server / backend · Skills: onion-architecture, fastify-best-practices, drizzle-orm-patterns, security
  - Owned: `server/src/modules/brief/{service.ts,repository.ts}`, `server/src/modules/_shared/smart-diff-classify.ts`, `server/src/modules/reviews/smart-diff/{classify.ts,constants.ts}`, `server/test/brief-service.test.ts`
  - Risk: high · Gotchas:
    - Hermetic test setup: fake container cast (`reviewRepo`, `repoIntel`, `config`, `llm: async () => mockLlm`) + in-memory `store`; `vi.mock` `settings/feature-models.js`; `MockLLMProvider.calls.length === 1`.
    - Never import `IntentService` (AC-11).
    - Errors must not echo provider payloads or keys.
    - `RunLogger` has no `warn`; use the pino `req.log` shape `info(obj, msg)`.
  - Acceptance:
    - `cd server && pnpm typecheck && pnpm exec vitest run test/brief-service.test.ts test/smart-diff-classify.test.ts test/smart-diff-build.test.ts` green;
    - failure tests assert the store is byte-identical before and after.

### Phase 4 — Routes
- [ ] **T5 routes [AC-2, AC-3, AC-20, AC-31, AC-32, AC-34, AC-35]**:
  - `GET /pulls/:id/brief` and `POST /pulls/:id/brief`, both with `{params: IdParams, response: {200: BriefResponse}}`.
  - POST config: `rateLimit: {max:10, timeWindow:'1 minute'}`.
  - Handlers: `getContext` → one service call.
  - Register `brief` in `server/src/modules/index.ts`.
  - → AC-2, AC-3, AC-20, AC-31, AC-32, AC-34, AC-35 → `brief.it.test.ts`: `test_get_none_then_ready`, `test_post_replaces_generated_at`, `test_404_foreign_pr`, `test_502_cache_untouched`; plus a live 429 check.
  - Module/Type: server / backend · Skills: fastify-best-practices, security
  - Owned: `server/src/modules/brief/routes.ts`, `server/src/modules/index.ts`, `server/test/brief.it.test.ts`
  - Risk: low · Gotchas:
    - rate limiting is off under `NODE_ENV=test`, so 429 is checked live;
    - the it test follows the `blast.it.test.ts` pattern (testcontainers, `MockLLMProvider` via overrides) and skips without Docker.
  - Acceptance:
    - `pnpm exec vitest run --exclude '**/*.it.test.ts'` green;
    - `pnpm exec vitest run brief.it` green when Docker is available;
    - live: `for i in $(seq 11); do curl -s -o /dev/null -w '%{http_code}\n' -X POST :3001/pulls/<id>/brief; done` ends in `429`;
    - `GET` after `POST` returns `meta` with all 6 fields + `stale`.

## Testing strategy
- Mandatory (user):
  - post-validation of paths (T3);
  - exactly one LLM call with a mocked llm (T4 `test_one_llm_call`);
  - cache hit/stale (T4);
  - contract parity (T1, `shared-contracts-sync.test.ts`).
- server: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`; integration: `pnpm exec vitest run brief.it`.
- client: `cd client && pnpm typecheck && pnpm test`. Then open `/repos/<id>/pulls/<n>`:
  - Overview: Generate → brief → reload (GET only) → stale after changing `head_sha`;
  - click a focus link → diff expanded and scrolled. Stop `pnpm dev` before any `pnpm build`.

## Risks & mitigations
- The model returns many ungrounded paths, so the brief comes back empty → accepted (AC-26 empty states); `dropped` is logged for tuning.
- `completeStructured` retries silently → `maxRetries: 0` + a call-count test.
- The contract edit drifts between copies → T1 only, `cmp` + sync test.
- T6 is ready before the server → T6 tests mock `api`; the live check comes after T5.

## Red-flags check
- [x] Every requirement (AC-1..35) maps to a task
- [x] No specification was authored or edited
- [x] Execution mode recorded (multi-agent, assumed → confirm)
- [x] Dependencies form a DAG
- [x] Concurrent tasks (T2, T3, T6, T7) have non-overlapping owned paths
- [x] Every Acceptance is a command or a named test
- [x] Existing shared contract edit explicitly called out (T1)

## Amendments

### Amend 1 — AC-36, AC-37 (delivered)
- [x] **T4b [AC-36, AC-37]** changed line ranges in the model input (AC-36) + focus line clamp with `line_clamped` trace (AC-37). Delivered in the fix iteration, commit `9c34d0d`.

### Amend 2 — AC-38..AC-40 (AC-28 narrowed to changed files) · Execution: single-agent
- [ ] **T8 risk expand, risk nav, file-not-in-diff + self-review cosmetics [AC-28 (narrowed), AC-38, AC-39, AC-40]** → AC-38, AC-39, AC-40 (+ AC-28 narrowed) → `test_risk_expand_toggle_aria`, `test_risk_ref_links_diff_no_line`, `test_not_in_diff_label_blob_link`, `test_focus_in_diff_links_tab`.
  - **Action:**
    1. **Changed-file set.** Pass `changedFiles={pr.files.map(f => f.path)}` from `page.tsx` through `OverviewTab` to `PrBriefCard`; the card has no PR file list today. Build `inDiff = new Set(changedFiles)`.
    2. **Risk expand (AC-38).** Each risk row header is a `<button aria-expanded>`, collapsed by default and toggled by click, Enter or Space (native button behaviour). `explanation` renders only when expanded, as text.
    3. **Risk file refs (AC-39).** A ref in `inDiff` is a `next/link` to `<pathname>?tab=diff&file=<enc>`, with no `line`. Clicking it must not toggle the row (`stopPropagation`, or keep the link outside the button).
    4. **Not in diff (AC-40).** A focus item or risk ref whose file is not in `inDiff` gets the label `brief.notInDiff` ("File not in this PR's diff"). It links to `https://github.com/${repoFullName}/blob/${headSha}/${path}` with `target="_blank" rel="noopener noreferrer"`. If `repoFullName` or `headSha` is missing, show the label with no link. Focus items in `inDiff` keep the AC-28 `?tab=diff&file&line` link.
  - **Cosmetic, no behaviour change** (from pr-self-review):
    - [ ] stable list keys in PrBriefCard (`${file}:${line}` for focus, `${severity}:${title}` for risks, `key` for missing), not the index;
    - [ ] cost via `new Intl.NumberFormat('en', {style:'currency', currency:'USD', maximumFractionDigits: 4})` (module const) instead of `` `$${toFixed(4)}` ``;
    - [ ] unique diff line ids that include the file path. `FileCard` passes `path` to `CodeLine`, and the id becomes `diff-line-${encodeURIComponent(path)}-${newNo}`. Update the DiffTab test query (`DiffTab.test.tsx:83`);
    - [ ] `FileCard` and `DiffGroup` re-open when `focusFile` changes without a remount: `useEffect(() => { if (isFocus / hasFocus) setOpen(true) }, [isFocus / hasFocus])`.
  - **Module/Type:** client / ui · **Skills:** react-best-practices, react-testing-library, next-best-practices, security (external link `rel`)
  - **Owned paths:**
    - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (one prop only)
    - `.../_components/OverviewTab/{OverviewTab.tsx,PrBriefCard.tsx,PrBriefCard.test.tsx,styles.ts}`
    - `client/messages/en/brief.json`
    - `client/src/components/diff-viewer/{CodeLine/CodeLine.tsx,FileCard/FileCard.tsx,DiffGroup/DiffGroup.tsx}`
    - `.../_components/DiffTab/DiffTab.test.tsx`
  - **Depends-on:** T6, T7 (done) · **Risk:** low
  - **Known gotchas:**
    - `import type` only from `@devdigest/shared`;
    - a nested interactive element inside the row button is invalid HTML, so render refs as a sibling of the toggle button;
    - jsdom needs a `scrollIntoView` stub (already in the DiffTab test);
    - a missing i18n key renders the raw key.
  - **Acceptance:**
    - `cd client && pnpm typecheck && pnpm exec vitest run PrBriefCard DiffTab` green;
    - `test_risk_expand_toggle_aria`: explanation hidden → shown after click and after Enter; `aria-expanded` false → true;
    - `test_risk_ref_links_diff_no_line`: href has `tab=diff&file=`, no `line=`;
    - `test_not_in_diff_label_blob_link`: blast-only fixture shows the label and href `https://github.com/o/r/blob/<sha>/<path>`, for both a focus item and a risk ref;
    - `test_focus_in_diff_links_tab`: in-diff focus item keeps `?tab=diff&file=…&line=…`;
    - live: Overview expand/collapse works with the keyboard; a not-in-diff link opens GitHub.

### Amend 3 — AC-41, AC-42 (project_specs from Project Context) · Execution: single-agent
- [ ] **T9 project specs in the brief input [AC-41, AC-42, AC-12]**
  - **AC-IDs:** AC-41, AC-42, AC-12 (`project_specs` is no longer always missing)
  - **Action:**
    1. **Collect paths in `service.ts` `generate`.** Mirror `run-executor.ts:226-240`, with no new readers:
       - `agents = await container.agentsRepo.listEnabled(ws)`;
       - for each agent, `container.agentsRepo.linkedSkills(agent.id)`, keeping skills with `skill.enabled`;
       - `paths = resolveSpecPaths({ agentPaths: agents.flatMap(a => a.contextDocPaths ?? []), loadedSkills: <all enabled linked skills>.map(l => ({ paths: l.skill.contextDocPaths ?? [] })) })`. `resolveSpecPaths` handles the dedup.
    2. **Read each path** with `readDocument(container.git, {owner, name} from container.reviewRepo.getRepo(pull.repoId), p)` inside try/catch. Readable paths go to `specs_read` with their text; anything that throws (path guard or ENOENT) goes to `specs_missing`.
    3. **Hand to the builder:** pass `specs: {path, text}[]` to `buildBriefInput`.
    4. **Log:** add `specs_read` and `specs_missing` (path lists) to the existing single generation log entry (AC-42).
    5. **`input.ts`:** change `specs: null` to `specs: {path, text}[]`.
       - Each spec renders as `wrapUntrusted('project_specs: <path>', text)`.
       - Specs are still the first thing dropped under the 8k budget (AC-13 order unchanged).
       - `missing` gets `project_specs` iff no spec text was read. If specs were read and then dropped for budget, `truncated: true` and `project_specs` stays out of `missing`.
  - **Module/Type:** server / backend · **Skills:** onion-architecture, security, typescript-expert
  - **Owned paths:** `server/src/modules/brief/service.ts`, `server/src/modules/brief/input.ts`, `server/test/brief-service.test.ts`, `server/test/brief-input.test.ts`
  - **Depends-on:** T2, T4 (done); Project Context port (done)
  - **Risk:** low
  - **Known gotchas:**
    - The only new imports are `resolveSpecPaths` (`project-context/injection.js`) and `readDocument` (`project-context/documents.js`), the same public helpers `run-executor.ts:12-13` uses. Agents and skills are reached via `container.agentsRepo` only; never import `agents/` or `skills/` modules.
    - Spec text is untrusted, so it must never appear outside `wrapUntrusted`.
    - `readDocument` needs the clone on disk. In a worktree, set an absolute `DEVDIGEST_CLONE_DIR` (server INSIGHTS) or every path lands in `specs_missing`.
    - Hermetic test setup: the fake container gets `agentsRepo` (`listEnabled`, `linkedSkills`) and a `MockGitClient` whose `clonePathFor` points at a tmp dir holding one real file.
    - Still exactly one LLM call.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm exec vitest run test/brief-input.test.ts test/brief-service.test.ts` green. Named tests:
    - `test_specs_wrapped_untrusted` (input): the spec text appears only inside untrusted delimiters, and `missing` lacks `project_specs`;
    - `test_specs_dropped_first_over_budget` (input): an oversized spec is dropped before description and issue; `truncated: true`;
    - `test_no_specs_missing_key` (input): with no specs, `missing` contains `project_specs`;
    - `test_specs_dedup_enabled_only` (service): the same path on 2 agents + 1 skill is read once; disabled skills and agents are ignored;
    - `test_specs_read_missing_logged` (service): one readable path + one `../etc/passwd` path give `specs_read=[good]` and `specs_missing=[bad]` in the log, with `llm.calls.length === 1`.

### Amend 4 — AC-43, AC-44, AC-21 header order (verdict in the brief card) · Execution: single-agent
- [ ] **T10 latest-review verdict in the brief header [AC-43, AC-44, AC-21]**
  - **AC-IDs:** AC-43, AC-44, AC-21 (header order: verdict → summary → cost/tokens → ↻)
  - **Action:**
    1. **Shared helper.** Add `verdictBannerProps(review)` in `_components/VerdictBanner/verdict.utils.ts`, returning `{verdict, summary, score, findingsCount, blockers, agentName} | null` (null when `!review.verdict`). Move the blockers rule out of `ReviewRunAccordion.tsx:61-62` into it unchanged: `severity === "CRITICAL" && !dismissed_at`.
    2. **ReviewRunAccordion.** Spread the helper result into its existing `<VerdictBanner>` (`:144`). No behaviour change; drop the local `blockers` calc only if nothing else uses it (`:104` does, so read it from the helper result).
    3. **PrBriefCard.** Call `usePrReviews(prId)`: same `["reviews", prId]` query as the page, so it adds no fetch and no LLM call. Take `latest = reviews?.find(r => r.verdict)` (reviews come newest-first) and `props = latest && verdictBannerProps(latest)`.
       - If `props` is set, render `<VerdictBanner {...props} />` (it already draws the score ring) as the first header row, above `summary`.
       - Otherwise render nothing for it: no placeholder, no error (AC-44).
  - **Module/Type:** client / ui · **Skills:** react-best-practices, frontend-architecture, react-testing-library
  - **Owned paths:**
    - `.../_components/OverviewTab/{PrBriefCard.tsx,PrBriefCard.test.tsx}`
    - `.../_components/VerdictBanner/{verdict.utils.ts,verdict.utils.test.ts}`
    - `.../_components/ReviewRunAccordion/ReviewRunAccordion.tsx`
  - **Depends-on:** T6, T8 (done) · **Risk:** low
  - **Known gotchas:**
    - `import type` only from `@devdigest/shared`; `Verdict` is a type cast as in ReviewRunAccordion.
    - The card test must mock `usePrReviews` along with `useBrief`.
    - Run the ReviewRunAccordion/FindingsTab tests to prove the refactor is a no-op.
  - **Acceptance:** `cd client && pnpm typecheck && pnpm exec vitest run PrBriefCard verdict.utils FindingsTab ReviewRunAccordion` green. Named tests:
    - `test_verdict_props_blockers` (utils): CRITICAL non-dismissed findings count as blockers; dismissed and lower severities don't; no verdict returns `null`;
    - `test_brief_header_shows_latest_verdict` (card): with 2 reviews, the newest one's verdict text, "N findings · M blockers" and score render in the card header, before the summary;
    - `test_brief_no_review_no_verdict` (card): with an empty reviews list, no verdict or score element appears, while summary, risks and focus still render.
  - Live: the card header verdict and score match the Agent runs tab banner of the newest review, with no new POST.

## AC → task → test traceability
| AC | Task(s) | Test(s) |
|---|---|---|
| AC-1 | T6 | `test_none_shows_generate` |
| AC-2 | T6, T5 | `test_ready_layout_header`; `test_get_none_then_ready` |
| AC-3 | T6, T5 | `test_ready_layout_header` (↻); `test_post_replaces_generated_at` |
| AC-4 | T6 | `test_inflight_skeleton_busy` |
| AC-5 | T1, T4 | `contracts.test.ts` brief case; `test_one_llm_call` (meta saved) |
| AC-6 | T4 | `test_stale_no_regen` |
| AC-7 | T6 | `test_stale_notice` |
| AC-8 | T4 | `test_one_llm_call` |
| AC-9 | T4 | `test_uses_risk_brief_model` |
| AC-10 | T2 | `test_input_no_hunks` |
| AC-11 | T4 | `test_no_intent_no_compute` |
| AC-12 | T2, T9 | `test_missing_keys`; `test_no_specs_missing_key` |
| AC-13 | T2 | `test_budget_order` |
| AC-14 | T2 | `test_top50_truncation` |
| AC-15 | T4 | `test_malformed_output_llm_failed` |
| AC-16 | T3 | `test_drops_invented_path`, `test_normalizes_prefixes` |
| AC-17 | T3 | `test_drops_bad_lines` |
| AC-18 | T3 | `test_order_and_cap` |
| AC-19 | T4 | `test_one_llm_call` (asserts log fields) |
| AC-20 | T1, T5 | `test_contract_parity`; `test_get_none_then_ready` (response schema) |
| AC-21 | T6, T10 | `test_ready_layout_header`; `test_brief_header_shows_latest_verdict` (verdict first) |
| AC-22 | T6 | `test_risk_icon_text` |
| AC-23 | T6 | `test_focus_link_href` |
| AC-24 | T6 | `test_ready_layout_header` (Intent/Blast cards present) |
| AC-25 | T6 | `test_missing_line` |
| AC-26 | T6 | `test_empty_states` |
| AC-27 | T6 | hardcoded-label grep in T6 Acceptance + `brief.json` keys |
| AC-28 | T6, T8 | `test_focus_link_href`; `test_focus_in_diff_links_tab` |
| AC-29 | T7 | `test_deeplink_expands_collapsed_group_file` |
| AC-30 | T7 | `test_deeplink_scrolls_line` |
| AC-31 | T4, T5, T6 | `test_model_not_configured`; `test_error_retry_keeps_prior` (Settings text) |
| AC-32 | T4, T5 | `test_llm_failed_keeps_cache`; `test_502_cache_untouched` |
| AC-33 | T6 | `test_error_retry_keeps_prior` |
| AC-34 | T5 | live curl loop → `429` (rate limit is off under NODE_ENV=test) |
| AC-35 | T4, T5 | `test_pr_not_found`; `test_404_foreign_pr` |
| AC-36 | T4b | `brief-input.test.ts` ranges case (commit `9c34d0d`) |
| AC-37 | T4b | `brief-validate.test.ts` clamp case (commit `9c34d0d`) |
| AC-38 | T8 | `test_risk_expand_toggle_aria` |
| AC-39 | T8 | `test_risk_ref_links_diff_no_line` |
| AC-40 | T8 | `test_not_in_diff_label_blob_link` |
| AC-41 | T9 | `test_specs_wrapped_untrusted`, `test_specs_dedup_enabled_only`, `test_specs_dropped_first_over_budget` |
| AC-42 | T9 | `test_specs_read_missing_logged` |
| AC-43 | T10 | `test_brief_header_shows_latest_verdict`, `test_verdict_props_blockers` |
| AC-44 | T10 | `test_brief_no_review_no_verdict` |
