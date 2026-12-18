# Verification: eval-pipeline (specs/eval-pipeline.md, AC-1..AC-56, Amendment 1, D-1..D-7)

- Branch: `feat/hw06-eval-pipeline`
- Commits: `a5b09e8..HEAD`, 7 commits:
  - 77c329d W1
  - 1919ade W2
  - 7564376 W3
  - 5bc69f1 W4–W5
  - 3da51b9 fix AC-40/13
  - 09d3d9a pricing
  - 578ce58 executor error log
- Date: 2026-12-09
- Plan: `specs/eval-pipeline.plan.md`
- Verifier: `plan-verifier` (Sonnet, read-only)

## Summary

- 56 ACs in scope: **54 PASS, 2 PASS-MANUAL (AC-52, AC-53), 0 FAIL, 0 partial**.
- AC-40, which the first verification pass found PARTIAL, is now PASS. It was fixed in 3da51b9 and re-verified (see AC-40 row).
- Line numbers are from grep and spot reads. Tests are named by `test_*` titles or file.
- Abbreviations used in the matrix:
  - `CS` = `server/src/modules/evals/case-service.ts`
  - `RS` = `run-service.ts`
  - `RE` = `run-executor.ts`
  - `SC` = `scoring.ts`
  - `SN` = `snapshot.ts`
  - `MP` = `mappers.ts`
  - `IT` = `server/test/evals.it.test.ts`
  - `EX` = `server/test/eval-run-executor.test.ts`
  - `CT` = `server/test/eval-case-service.test.ts`
- Some rows cite the Evals tab, the Eval Dashboard, FindingCard or the Evals-tab/MetricCards/AgentEvalView component. For these the verifier read the component and matched its test by name only, without reading every assertion.

## Matrix

| AC | status | implementation file:line | test | commit |
|---|---|---|---|---|
| AC-1 | PASS | `client/.../FindingCard/FindingCard.tsx` (action between Dismiss and the others) | `FindingCard.test.tsx` | 7564376 |
| AC-2 | PASS | `CS` preview (`:38-52`), `EvalCasePreviewModal.tsx` | `CT test_preview_persists_nothing` | 7564376 |
| AC-3 | PASS | `CS` create | `IT test_accepted_201_must_find_confirmed`; `CT test_accepted_creates_must_find_confirmed` | 7564376, 5bc69f1 |
| AC-4 | PASS | `CS`; `EvalCasePreviewModal.tsx:93` (`saveDraft`) | `IT test_dismissed_draft_then_confirm`; `EvalCasePreviewModal.test.tsx:63` ("Save as draft") | 7564376 |
| AC-5 | PASS | `CS:38` `finding_undecided` | `IT test_undecided_422_no_row`; `CT test_undecided_422` | 7564376 |
| AC-6 | PASS | `CS:39,41` `finding_has_no_agent` | `CT test_no_agent_422` | 7564376 |
| AC-7 | PASS | `CS:44,52` `diff_unavailable` | `CT test_diff_unavailable_422` | 7564376 |
| AC-8 | PASS | `CS:50` `fragment_too_large`; `SN:5` `MAX_FRAGMENT_CHARS = 60_000` | `CT test_fragment_too_large_422_no_truncation` | 7564376 |
| AC-9 | PASS | `CS:87` `created: false`; unique index in `server/src/db/schema/eval.ts` plus migration 0014 | `IT test_idempotent_200_created_false_and_raw_duplicate_rejected` | 77c329d, 7564376 |
| AC-10 | PASS | `eval_case_id` on findings (`reviews/findings.ts`, `review.repo.ts`); FindingCard state | `IT test_pulls_reviews_carry_eval_case_id`; `FindingCard.test.tsx` | 1919ade, 7564376 |
| AC-11 | PASS | `CS` stores fragment and PR meta at creation | `IT test_case_unchanged_after_pr_and_finding_update`; `CT test_snapshot_immutable_after_pr_change` | 7564376 |
| AC-12 | PASS | `CS:93,152` `invalid_range`; `SN:58` `rangeInFragment` | `CT test_invalid_range_422` | 7564376 |
| AC-13 | PASS | `MP:82` `got`, `MP:51-52` `gotCount`; `EvalsTab/CaseRow.tsx`, `EvalsTab.tsx` | `mappers.test.ts:36`; `EvalsTab.test.tsx` | 1919ade, 3da51b9 |
| AC-14 | PASS | `CS` patch (confirm bumps `updated_at`) | `CT test_confirm_draft_bumps_updated_at`; `IT test_dismissed_draft_then_confirm` | 7564376 |
| AC-15 | PASS | `CS` patch (strips read-only fields, `:152` re-validates range) | `CT test_patch_ignores_input_diff` | 7564376 |
| AC-16 | PASS | per-run `case_snapshot` column; case delete in `CS` | `IT test_delete_case_keeps_run_result_snapshot` | 7564376 |
| AC-17 | PASS | `RS:49` `provider_not_configured` | `EX test_provider_not_configured_0_calls` | 7564376 |
| AC-18 | PASS | `RS:42` `no_confirmed_cases` | `EX test_no_confirmed_cases_422_no_run` | 7564376 |
| AC-19 | PASS | `RS` start returns 202; UI polling and disabled button in `AgentEvalView.tsx`, `EvalsTab.tsx` | `IT test_start_202_then_poll_completed_no_product_rows`; `EX test_start_returns_running_then_completes` | 7564376, 5bc69f1 |
| AC-20 | PASS | `server/src/modules/_shared/review-prompt.ts`, `RE` | `EX test_messages_exclude_hidden_expectation` | 1919ade, 7564376 |
| AC-21 | PASS | `RE` grounding (kept and dropped with reasons) | `EX test_offhunk_finding_dropped_with_reason` | 7564376 |
| AC-22 | PASS | `SN` snapshot at start | `server/test/eval-run-snapshot.test.ts` (in `verify:l06`) | 77c329d, 7564376 |
| AC-23 | PASS | `SN:13` `datasetVersion` | `src/modules/evals/snapshot.test.ts` | 77c329d |
| AC-24 | PASS | `SN:32` `buildConfigSnapshot`, `promptHash`/`skillHash` (`SN:9-10`) | `EX test_config_snapshot_fields_and_skill_hash` | 77c329d, 7564376 |
| AC-25 | PASS | `RE` sequential loop | `EX test_one_call_per_case_sequential` | 7564376 |
| AC-26 | PASS | `RE:17` `CASE_TIMEOUT_MS = 120_000`, `RE:71-81` timeout race | `EX test_case_timeout_error` | 7564376 |
| AC-27 | PASS | `RE:98,128-129` `time_cap`/`cost_cap`, `RE:225` | `EX test_time_cap_partial`; `EX test_cost_cap_partial` | 7564376 |
| AC-28 | PASS | `RS:39` `eval_run_in_progress` (409) | `IT test_second_start_409`; `EX test_409_while_running` | 7564376 |
| AC-29 | PASS | `RE:225` `all_errored` | `EX test_one_error_completed_all_error_failed` | 7564376 |
| AC-30 | PASS | `MP:11,88-101` read-time `interrupted`; `RS:88-89` | `mappers.test.ts:17,25`; `IT test_stale_running_reads_failed_interrupted`; `EX test_stale_running_allows_new_run` | 1919ade, 7564376 |
| AC-31 | PASS | `RE`, `server/src/db/schema/eval.ts` | `EX test_run_detail_all_fields`; `IT test_start_202_then_poll_completed_no_product_rows` | 7564376 |
| AC-32 | PASS | `RE:239-242` `agent_calls`, `scoring_llm_calls: 0` | `EX ... (AC-32)` finish-log assertion | 7564376 |
| AC-33 | PASS | `SC:54,80` pure `scoreCase`/`scoreRun` (data-only signatures) | `src/modules/evals/scoring.test.ts` (zero-LLM-call test) | 77c329d |
| AC-34 | PASS | `SC` inclusive overlap | `scoring.test.ts` table | 77c329d |
| AC-35 | PASS | `SC` formulas | `scoring.test.ts` (21 tests) | 77c329d |
| AC-36 | PASS | `SC` null denominators; UI "n/a" in `components/eval/` | `scoring.test.ts`; `MetricCards.test.tsx` | 77c329d, 1919ade |
| AC-37 | PASS | `client/src/components/eval/MetricCards.tsx`, `EvalsTab.tsx` | `MetricCards.test.tsx`; `EvalsTab.test.tsx` | 1919ade, 7564376 |
| AC-38 | PASS | `eval.utils.ts:55` `datasetChanged`; `MetricCards.tsx:57` note | `eval.utils.test.ts`; `MetricCards.test.tsx` | 1919ade |
| AC-39 | PASS | `components/eval/RunMeta.tsx` | `AgentEvalView.test.tsx`, `EvalDashboard.test.tsx`, `CompareModal.test.tsx` | 1919ade, 7564376 |
| AC-40 | PASS (re-verified) | `RunDetailModal.tsx:39` `t("expectedGot", { expected: r.expected_count, got: r.got_count })`; `MP:133-134` sets `expected_count` and `got_count` from `expectedCount(expectation)` and `gotCount(findings)`; `gotCount` (`MP:51-52`) excludes `unlabeled`; contract `eval-suite.ts:173-174` on both server and client | `mappers.test.ts:47` ("expected by expectation; got excludes unlabeled findings", asserts `{expected_count:1, got_count:2}`); `RunDetailModal.test.tsx:63` | 7564376, 3da51b9 |
| AC-41 | PASS | `CompareModal.tsx`, `RunsTable.tsx` | `CompareModal.test.tsx` | 7564376 |
| AC-42 | PASS | `app/eval/_components/prompt-diff.ts` | `prompt-diff.test.ts` | 7564376 |
| AC-43 | PASS | `CompareModal.tsx` warning | `CompareModal.test.tsx` | 7564376 |
| AC-44 | PASS | `AgentEvalView.tsx:22` regression banner | `AgentEvalView.test.tsx` | 7564376 |
| AC-45 | PASS | `client/src/vendor/ui/nav.ts:33` (`key: "eval"`, `label: "Eval Dashboard"`, `href: "/eval"`) | `client/src/vendor/ui/nav.test.ts` | 7564376 |
| AC-46 | PASS | `EvalDashboard.tsx`, `app/eval/page.tsx` | `EvalDashboard.test.tsx` | 7564376 |
| AC-47 | PASS | `AgentEvalView.tsx`, `app/eval/[agentId]/page.tsx` | `AgentEvalView.test.tsx` | 7564376 |
| AC-48 | PASS | `client/messages/en/eval.json`; tab key `editor.tabs.evals` (`AgentEditor/constants.ts:15`) | component tests render via i18n | 1919ade, 7564376 |
| AC-49 | PASS | typed 404s in `CS`, `RS`, routes | `IT test_foreign_ids_404_codes`; `EX test_foreign_agent_404`; `CT test_foreign_workspace_404` | 7564376, 5bc69f1 |
| AC-50 | PASS | `server/src/modules/evals/routes.ts` uses the shared contracts; `eval-suite.ts` is in both vendor copies | `server/test/eval-contracts-parity.test.ts` (38 tests) | 77c329d, 5bc69f1 |
| AC-51 | PASS | `server/package.json` `verify:l06` | the four files, 61 tests green (see Gates) | 5bc69f1 |
| AC-52 | PASS-MANUAL | 8 confirmed cases for General Reviewer (5 `must_find`, 3 `must_not_flag`) from real accepted/dismissed findings on PR #2 and demo PR #13; `dataset_version` 154a91ed… (checked in the DB by the main session) | manual | n/a |
| AC-53 | PASS-MANUAL | v1 (agent v4) recall 0.80 / precision 0.71 / citation 1.00 / 5/8 / $0.218. v2 (v5, "blockers only") 0.60 / 0.67 / 1.00 / 4/8 / $0.190, with one `model_error` case root-caused to an Anthropic adapter reprompt bug fixed in PR #14. v3 (v6, "flag every line") 0.80 / 0.64 / 1.00 / 4/8 / $0.305, unlabeled 8→22, test-local-helper flips to fail. Compare v4→v6 screenshot shows deltas and prompt diff. | manual | 09d3d9a (pricing, so cost is reported) |
| AC-54 | PASS | `agent_id` FK `onDelete: 'cascade'` for runs (`server/src/db/schema/eval.ts:55`); cases keep the owner id and routes return 404 | `IT test_agent_delete_cascades_runs_cases_404`; `CT test_case_of_deleted_agent_404` | 77c329d, 7564376 |
| AC-55 | PASS | `RE` persists the result row per case | `EX test_result_row_written_before_next_case`; `EX test_crash_midrun_keeps_written_results`; `IT test_progressive_results_visible_during_run`; `IT test_interrupted_run_keeps_written_results` | 7564376, 5bc69f1 |
| AC-56 | PASS | `RE:122` (`case_cap` skipped rows), `RE:225` | `EX test_case_cap_52_cases_partial`; `IT test_case_cap_rows_listed_as_skipped` | 7564376, 5bc69f1 |

## Gates

- **`cd server && pnpm verify:l06`: PASS.**
  - Typecheck is clean.
  - 4 files, 61 tests passed:
    - `scoring.test.ts`: 21
    - `eval-contracts-parity.test.ts`: 38
    - `eval-run-snapshot.test.ts`: 1
    - `eval-migrations.it.test.ts`: 1 (ran against Docker, not skipped)
- **Server unit tests** (`vitest run --exclude '**/*.it.test.ts'`): 52 files, 495 tests passed.
- **`server/test/evals.it.test.ts`** (Docker): 15 tests passed.
- **Client:** `pnpm typecheck` clean. `pnpm test`: 36 files, 126 tests passed. `pnpm build` green (main session).
- **Later commits:**
  - 09d3d9a: `claude-sonnet-4-6` priced at `{in: 3.0, out: 15.0}` at `server/src/adapters/llm/pricing.ts:24`.
  - 578ce58: `RE` logs the case error name and truncated message through `logger`. It is not written to the stored result.
- **Live app** (main session, Playwright): `/eval`, `/eval/<agent>`, the agent's Evals tab and the PR page each returned 200 with no console errors. Compare v4→v6 was screenshotted.

## Known limitations

Matching is line-based (AC-34: same file plus inclusive line overlap). It cannot tell whether a finding is about the same issue as the case, only whether it sits in the same place. Observed on the real dataset:

1. **Line shift.** `ssrf-share-webhook`: the case zone is at line 160 but the agent reported the finding at line 172. The zone is missed even though the finding is the right one.
2. **Different finding in the zone.** `send-status-unchecked`: its zone was hit by a different SSRF finding, so the case matches the wrong issue.
3. **Duplicate matches inflate precision.** Several findings overlapping one zone each count as matches, so precision rises without more issues being found.

Other known limitation from the spec:
- A timed-out model call is not cancelled, and its late cost is not counted toward the US$2.00 cap (AC-26). The 15-minute cap is the backstop.

## Final gate: PASS

All 54 automated ACs have implementation and test evidence. AC-52 and AC-53 are PASS-MANUAL on the recorded delivery evidence. The earlier AC-40 PARTIAL is closed by 3da51b9.

---

# Verification — Amendment 2 / 2.1 (mentor follow-ups, 2026-12-10)

- Scope: AC-57..AC-78 (new) + changed AC-13, 15, 37, 38, 44, 46, 48; decisions D-8..D-15; plan Phase 7 (T15–T25).
- Commits: `34578da..HEAD` (b78af53 W7, 22c91be W8, dff74e9 W9, 9b91eaa, 6057abb W10, d19609b T25, 049432a refactor).
- Verifiers: `plan-verifier` (Sonnet) — **PASS**, 0 PARTIAL / 0 MISSING; `architecture-reviewer` (Sonnet) — **PASS** (0 critical / 0 high; the 2 medium cross-feature imports fixed in 049432a).

| AC | status | implementation | test |
|---|---|---|---|
| AC-13 | PASS | latest result across scopes, control arm excluded (`repository.ts`) | `mappers.test.ts`, `EvalsTab.test.tsx` |
| AC-15 | PASS | `input_diff` editable only for manual cases (`case-service.ts`) | `test_patch_finding_case_diff_unchanged`, contract parity |
| AC-37/38/44 | PASS | `fullSuiteRuns` (`components/eval/eval.utils.ts`) | `test_full_suite_only_baseline`, "headline metrics ignore a newer single-case run" |
| AC-46 | PASS | agent-only recent runs (`repository.ts`, `EvalDashboard.tsx`) | `EvalDashboard.test.tsx` |
| AC-48 | PASS | `eval.json` keys; skill tab label hardcoded (B4) | `CaseEditorModal.test.tsx` |
| AC-57 | PASS | `dry-run-service.ts` + `execute-case.ts`; Run case in `CaseEditorModal` / `EvalCasePreviewModal` | `test_execute_case_one_call`, `eval-dry-run.test.ts`, it `test_dry_run_one_call_and_row_counts_unchanged` |
| AC-58 | PASS | dry-run service holds no store | `eval-dry-run.test.ts`, it row-count test |
| AC-59 | PASS | 504 `eval_timeout` / 502 `llm_failed`, 120 s | `eval-dry-run.test.ts`, it `test_dry_run_codes_zero_calls` |
| AC-60 | PASS | Cancel · Run case · Save / Save as draft, `aria-busy`, outdated marker | `CaseEditorModal.test.tsx`, `EvalCasePreviewModal.test.tsx` |
| AC-61 | PASS (live) | route rateLimit 10/min → `rate_limited` 429 | live curl: 10×422 `invalid_diff` then 429 `{"error":{"code":"rate_limited"}}`, 0 model calls |
| AC-62 | PASS | `scope: single_case`, single-case `dataset_version`; "single case" label | it `test_single_case_run_202_one_result_scope_label`, `test_single_case_run_scope_and_dataset_version` |
| AC-63 | PASS | `case_not_found` 404 / `case_not_confirmed` 422; drafts disabled | it `test_single_case_draft_422_foreign_404_running_409` |
| AC-64 | PASS | `scope='all'` for summaries/headline | `EvalsTab.test.tsx`, `eval.utils.test.ts` |
| AC-65..69 | PASS | Case Editor (agent + skill), `parseManualDiff`, manual = confirmed, diff edit, neutral framing | `case-input.test.ts`, `eval-case-service.test.ts`, it `test_manual_case_create_confirmed_both_kinds`, `test_patch_manual_diff_new_dataset_version_next_run` |
| AC-70..75 | PASS | skill tab, control/treatment arms, baseline snapshot, Δ, caps | `eval-skill-run.test.ts`, `SkillEvalsTab.test.tsx`, it `test_skill_run_2_calls_per_case_arms_persisted`, `test_skill_run_model_follows_skill_eval_setting`, `test_skill_run_partial_case_cap_and_409` |
| AC-76 | PASS | owner-kind isolation; skill delete cascades runs, cases 404 | it `test_agent_routes_exclude_skill_cases_and_vice_versa`, `test_skill_delete_cascades_runs_cases_404` |
| AC-77 | PASS | `/eval-skills`, dashboard Skills section | it `test_eval_skills_summary`, `EvalDashboard.test.tsx` |
| AC-78 | PASS | `CallCountHint` on every trigger; cost in `DryRunResult` | `CaseEditorModal.test.tsx` (`test_call_count_hint_values`), `eval.utils.test.ts` |

## Gates (Amendment 2)
- `cd server && pnpm verify:l06` — 5 files, **100 tests** (adds `snapshot.test.ts`).
- Server unit 558; integration `evals.it` 16 + `evals-a2.it` 12 + migrations + settings-models; `reviews.it` green with dev servers stopped (load-sensitive 10 s wait).
- Client typecheck clean, 142 tests, `pnpm build` green; reviewer-core 25.

## Final gate (Amendment 2): PASS
