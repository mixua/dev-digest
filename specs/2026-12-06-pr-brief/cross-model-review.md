# Cross-model review of plan.md

- **Reviewer model:** `google/gemini-4-neon` (Google family; plan/spec authored by Anthropic Claude Opus) via OpenRouter, role "staff engineer".
- **Input:** `spec.md` + `plan.md` + `AGENTS.md`, `server/AGENTS.md`, `client/AGENTS.md` — no conversation context.
- **Usage:** 12,244 in / 5,795 out tokens, $0.124.
- **Checklist:** AC coverage, risks, task order, onion boundaries, unnecessary complexity.

## Findings and decisions

| # | Severity | Finding | Decision |
|---|---|---|---|
| 1 | high | `BriefService` instantiates `BlastService` and imports `settings/feature-models` — cross-module coupling | **Rejected (partly).** `resolveFeatureModel` is the documented shared entry point (already used by `intent`). `BlastService` is the blast module's public service; reusing it is the only way to avoid duplicating blast mapping. Recorded as a known trade-off. |
| 2 | high | Missing owned files: `next-intl` loader for `brief.json`, `api.ts`, contract barrel | **Rejected / partly accepted.** All `messages/en/*.json` are auto-loaded (`client/src/i18n/request.ts`) and existing `api.get/post` is reused, so no change. The barrel export of new contract types is checked in T1. |
| 3 | high | `file_refs: []` passes the path check vacuously; normalized paths are not written back (breaks `?file=` deep-link) | **Accepted.** T3 drops risks with no valid file ref and stores the normalized paths. |
| 4 | medium | No named tests for the AC-19 log, AC-24 live cards, or the 422 route | **Accepted.** Tests added to T4 (log payload), T6 (live cards) and T5 (422). |
| 5 | medium | `BriefModelOutput` doesn't belong in the shared contract | **Accepted.** Kept local to `server/src/modules/brief/`. |
| 6 | medium | Unverified `timeoutMs`; rate limit keyed by IP, not workspace | **Accepted.** Timeout verified or wrapped with `AbortSignal.timeout`; POST rate-limit `keyGenerator` uses the workspace id. |
| 7 | low | Intent/Blast cards visibility before a brief exists (`status: none`) | **Accepted.** Live Intent/Blast cards stay visible in the `none` state; existing OverviewTab tests must pass. |
