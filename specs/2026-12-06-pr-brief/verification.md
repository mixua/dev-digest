# Verification — PR Why + Risk Brief (SPEC-2026-12-06-pr-brief)

- **Verifier:** `plan-verifier` (Sonnet, read-only), two passes on 2026-12-06: initial (26 PASS / 5 PARTIAL / 0 MISSING) → fix iteration → final re-check below.
- **Branch:** `feat/hw05-pr-brief` · spec `7d551da` (amended `6f73fba`) and plan `82489c5` committed before code.
- **Tests:** server 289 unit + 34 integration (incl. `brief.it.test.ts`), client 93, typecheck in all packages; both `brief.ts` copies identical.
- **Live checks (main session):** 11th POST/min → 429; layout in browser; focus click → `?tab=diff&file=…&line=…`; line 114 scrolled into view; log `brief: generated (1 LLM call)` with `llmCalls 1, tokensIn 693, estTokens 682, truncated false, dropped [], clamped []`.

Tests: BI `server/test/brief-input.test.ts` · BV `brief-validate.test.ts` · BS `brief-service.test.ts` · IT `brief.it.test.ts` · CT `contracts.test.ts` · SYNC `shared-contracts-sync.test.ts` · CARD `PrBriefCard.test.tsx` · DIFF `DiffTab.test.tsx`.

## Matrix AC → task → test → commit

| AC | Task | Test | Commit | Status |
|---|---|---|---|---|
| 1 | T6 | CARD none → Generate, live Intent/Blast visible | 8479bf9 | PASS ¹ |
| 2 | T5/T6 | IT GET none → ready; BS cache hit no LLM | 8318716 | PASS |
| 3 | T5/T6 | IT regenerate replaces `generated_at` | 8318716 | PASS |
| 4 | T6 | CARD in-flight skeleton, button disabled | 8479bf9 | PASS |
| 5 | T1/T4 | IT all meta fields | f29d56b, d895d6b | PASS |
| 6 | T4 | BS stale without regeneration; IT head sha change | d895d6b | PASS |
| 7 | T6 | CARD "New commits since this brief" next to ↻ | 6c133f4 | PASS |
| 8 | T4 | BS one LLM call (`maxRetries: 0`); live log | d895d6b | PASS |
| 9 | T4 | BS uses `risk_brief` model | d895d6b | PASS |
| 10 | T2 | BI no hunks / no `@@` | d48e39f | PASS |
| 11 | T4 | BS no stored intent → `missing` intent, 1 call | 9c34d0d | PASS |
| 12 | T2/T4 | BI missing keys | d48e39f | PASS |
| 13 | T2 | BI budget order | d48e39f | PASS |
| 14 | T2 | BI top-50 + omitted note | d48e39f | PASS |
| 15 | T3/T4 | BS malformed output → `llm_failed` | d895d6b | PASS |
| 16 | T3/T4 | BV invented path dropped; BS blast-only file kept | 62030de, 9c34d0d | PASS |
| 17 | T3 | BV bad lines (0, -3, 1.5) dropped | 62030de | PASS |
| 18 | T3 | BV severity order, focus cap 10 | 62030de | PASS |
| 19 | T4 | BS log payload; live log | d895d6b, 9c34d0d | PASS |
| 20 | T1/T5 | CT brief contract (line 0 rejected); route response schema; SYNC | 9c34d0d, 8318716 | PASS |
| 21 | T6 | CARD ready layout; browser | 8479bf9 | PASS |
| 22 | T6 | CARD severity label + title + file refs | 8479bf9 | PASS |
| 23 | T6 | CARD focus `file:line` link href | 8479bf9 | PASS |
| 24 | T6 | CARD live Intent/Blast cards | 8479bf9 | PASS |
| 25 | T6 | CARD "Data unavailable" line | 8479bf9 | PASS |
| 26 | T6 | CARD empty states (no risks / no focus) | 6c133f4 | PASS |
| 27 | T6 | labels from `brief.json` | 8479bf9 | PASS |
| 28 | T6/T7 | CARD href; live click | 8479bf9, f719f5b | PASS |
| 29 | T7 | DIFF deep-link expands file in collapsed group | f719f5b | PASS |
| 30 | T7 | DIFF `scrollIntoView`; live: line 114 in viewport | f719f5b | PASS |
| 31 | T4/T5/T6 | BS + IT 422 `model_not_configured`; CARD Settings hint | d895d6b, 8318716 | PASS |
| 32 | T4/T5 | IT 502 `llm_failed`, cache unchanged | 8318716 | PASS |
| 33 | T6 | CARD error + Retry keeps previous brief | 8479bf9 | PASS |
| 34 | T5 | live: 11th POST → 429 (rate limit off in tests) | 8318716 | PASS (live) |
| 35 | T4/T5 | BS + IT 404 `pr_not_found` (get + generate) | d895d6b, 8318716 | PASS |
| 36 | T2/T4 | BI ranges `114–121`, no `@@`/body | 9c34d0d | PASS |
| 37 | T3/T4 | BV line 1 → 114 clamp; BS log `clamped` | 9c34d0d | PASS |

### Amend 2 (P3) — scoped re-verification

| AC | Task | Test | Commit | Status |
|---|---|---|---|---|
| 28 (narrowed: in-diff focus → `?tab=diff&file&line`) | T8 | CARD "ready renders … focus link" | e7f3217 | PASS |
| 38 | T8 | CARD "risk row toggles explanation with aria-expanded"; live: Enter → `aria-expanded=true` | e7f3217 | PASS |
| 39 | T8 | CARD "risk ref in diff links to the diff tab without line"; live href without `line` | e7f3217 | PASS |
| 40 | T8 | CARD "not-in-diff focus item and risk ref show label and GitHub blob link" (`rel="noopener noreferrer"`) | e7f3217 | PASS |

T8 cosmetics (pr-self-review): stable list keys ✔ · `Intl.NumberFormat` cost ✔ · unique diff line ids with path ✔ · FileCard/DiffGroup re-open on focus change ✔ (e7f3217); server: `import type` in routes, model schema reuses `ReviewFocusItem` ✔ (168348f).

**Summary: 40 / 40 PASS · 0 PARTIAL · 0 MISSING.**

¹ Accepted deviation (plan Q4): the pre-existing IntentCard computes intent on first Overview open; the brief itself never calls the model on load and never computes intent.

## Open items
- AC-34 has no automated test (rate limit disabled under `NODE_ENV=test`); covered by the live check.

### Amend 3 + mentor review — scoped re-verification (2026-12-07)

| AC | Task | Test | Commit | Status |
|---|---|---|---|---|
| 12 (updated) | T2, T9 | BI `test_missing_keys`, `test_no_specs_missing_key`; live `missing: ['linked_issue']` | 97c33f0 | PASS |
| 41 | T9 | BI `test_specs_wrapped_untrusted`, `test_specs_dropped_first_over_budget`; BS `test_specs_dedup_enabled_only` | 97c33f0 | PASS |
| 42 | T9 | BS `test_specs_read_missing_logged`; live log `specs_read: ["docs/plans/hw04-blast-radius.md"], specs_missing: []` | 97c33f0 | PASS |

Mentor checklist (Project Context, ported from L05 lab): agent Context tab ✔ · skill Context tab ✔ · `GET /repos/:id/context` + `POST /repos/:id/context/reindex` ✔ · Project Context page (Reindex) ✔ · `context_doc_paths` (schema, migration 0013, both contracts) ✔ · run-executor injection (live trace `specs_read`, log "Project context: 1 spec(s) injected") ✔ · `docs/retros/ledger.md` ✔ · AC-IDs in every plan task + AC-1..AC-42 traceability table ✔.

**Summary: 42 / 42 PASS · 0 PARTIAL · 0 MISSING.**

### Amend 4 — VerdictBanner in the brief card (2026-12-07)

| AC | Task | Test | Commit | Status |
|---|---|---|---|---|
| 21 (verdict first in header) | T6, T10 | CARD `test_brief_header_shows_latest_verdict`; live PR #10: verdict above summary | b1971c5 | PASS |
| 43 | T10 | CARD `test_brief_header_shows_latest_verdict`, `verdict.utils.test.ts` `test_verdict_props_blockers`; live "Comment · 2 findings · 1 blockers · General Reviewer", PR score 53, no POST | b1971c5 | PASS |
| 44 | T10 | CARD `test_brief_no_review_no_verdict` (no verdict; summary, risk, focus link, Intent/Blast still render) | b1971c5 | PASS |

**Summary: 44 / 44 PASS · 0 PARTIAL · 0 MISSING.**
