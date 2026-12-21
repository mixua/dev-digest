# Insights — client

Non-obvious findings and gotchas. Add an entry whenever something surprised you,
so the next agent/session doesn't relearn it. Append-only — see the
`engineering-insights` skill for how entries are captured.

## What Works

- **2026-11-22** — Hover popovers rendered as a `position: fixed` child of the hovered cell must sit flush with it (`top: rect.bottom`, no gap): any gap fires the cell's `mouseleave` while the pointer crosses it, so the card closes before it can be reached/scrolled. Mount the popover only while hovered so its `usePrReviews` query stays lazy. Evidence: `client/src/app/repos/[repoId]/pulls/_components/FindingsPopover/FindingsPopover.tsx`, `PRRow/PRRow.tsx`.


## What Doesn't Work

- **2026-11-21** — Importing a VALUE (e.g. the `Severity` zod enum, `Severity.options`) from `@devdigest/shared` in client code passes `pnpm test` + `pnpm typecheck` but breaks the Next dev build: the page returns 500 with `Module not found: Can't resolve './contracts/findings.js'` (the shared barrel uses `.js` ESM specifiers Next/webpack can't resolve). Use `import type` only; derive runtime values locally. Always open the page in the running app, not just tests. Evidence: `client/src/vendor/shared/index.ts:17`, `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:8,41`.

- **2026-12-09** — Side effects inside a TanStack `queryFn` (e.g. `invalidateQueries` when an eval run is finished) re-fire on EVERY refetch/poll and once per mounted consumer (Compare mounts two runs). Keep `queryFn` a plain fetch and invalidate once on the observed `running → terminal` transition in a `useEffect` with a `useRef` of the previous status; dry-run mutations invalidate nothing. Evidence: `client/src/lib/hooks/evals.ts:121-123`.

## Codebase Patterns

- **2026-06-14** — Cross-route shared components live in `src/components/<Name>/` with an `index.ts` barrel, imported via `@/components/<Name>` (e.g. `diff-viewer`, `page-shell`). Vendored UI primitives (`Badge`, `CircularScore`) live in `src/vendor/ui` under `@devdigest/ui` — different home. Evidence: `client/src/components/diff-viewer/`.
- **2026-06-14** — The PR-list table is driven by two parallel constants that MUST stay length-aligned: `COLUMN_KEYS` (header keys + order) and `GRID` (CSS grid-template tracks). Adding a column = add to both AND render a matching cell in `PRRow.tsx`, else header/cells misalign silently. Evidence: `client/src/app/repos/[repoId]/pulls/constants.ts`.
- **2026-06-14** — i18n has only the `en` locale (`client/messages/en/`); new UI strings need a key under the right namespace file (e.g. `prReview.json`, `runs.json`) read via `useTranslations("<ns>")`. A missing key renders the raw key, not an error.
- **2026-12-06** — The green/success color token is `var(--ok)` (not `--success`/`--green`, which don't exist; red is `--crit`, muted `--text-muted`). Evidence: `client/src/app/settings/[section]/_components/SettingsView/_components/SettingsApiKeys/styles.ts:15,24`.

## Tool & Library Notes

- **2026-12-07** — `toLocaleString()` without a locale makes tests flaky across dev machines (uk_UA yields NBSP separators, so `"≈ 2,450 tokens"` text matches fail). Pass `"en-US"` for user-visible numbers asserted in tests. Evidence: `client/src/app/repos/[repoId]/project-context/_components/ProjectContextView.tsx`.

- **2026-12-06** — `pnpm build` writes into the same `.next/` the running `pnpm dev` uses — stop the dev server before a build check and restart it after, or the dev server breaks/exits. Evidence: `client/package.json` (`build`/`dev` scripts).
- **2026-12-06** — Playwright walks on the PR page: "Run Review" opens a dropdown (pick "Run all enabled agents" or an agent), and starting a run switches to the Findings tab (`onRunStart`); the "Files changed" tab text includes its count, so match it with `/^Files changed/`, not `exact`. Evidence: `client/src/app/repos/[repoId]/pulls/[number]/page.tsx:136`.

- **2026-12-19** — Supersedes the 2026-12-06 Playwright note: "Run Review" on the PR page now opens the multi-agent picker (all enabled agents pre-checked, `Clear`, "Run multi-agent review (N)") and navigates to `/multi-agent-review/<id>`; there is no one-or-all dropdown any more. `RunTraceDrawer` does not close on Escape — click its close (×) button, or the overlay keeps intercepting clicks. Evidence: `client/src/app/repos/[repoId]/pulls/[number]/_components/AgentPicker/AgentPicker.tsx`.

## Recurring Errors & Fixes

- **2026-11-30** — Escape handling belongs in the shared `Modal` (`src/vendor/ui/kit/Modal.tsx`), not per dialog: before it, Escape left the Create-skill modal's overlay on screen and blocked the page. Also: `ReviewRunAccordion`'s header is `role="button"` with nested buttons, so its accessible name contains "Delete this review run" — in tests/Playwright select nested buttons with `exact: true`, or the header (toggle) gets clicked instead.

- **2026-11-21** — Dev overlay "Updating a style property during rerender (borderColor) when a conflicting property is set (borderLeftColor)" comes from `FindingCard`: `borderColor` is itself a shorthand (all 4 sides) mixed with `borderLeftColor`, despite the "All-longhand" comment. Fires whenever a card's `focused` flips (j/k nav, severity filter). Fix: set `borderTopColor`/`borderRightColor`/`borderBottomColor` separately. Not fixed yet (HW L01 forbade touching `FindingCard`). Evidence: `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/styles.ts:10-13`.

## Session Notes

### 2026-11-21
- Severity counters + one-level filter in `FindingsPanel`; list and counters both come from `visibleFindings(findings, hideLow, severity)` so they can't drift (counts taken after hide-low, before the severity filter).
- Hide low confidence now hides confidence ≤ 0.7 (`> LOW_CONFIDENCE_THRESHOLD` stays visible); boundary test in `FindingsPanel.test.tsx`.

## Open Questions

### HW07 · Export to CI (2026-12-20)
- **2026-12-20** (Codebase Patterns) — the kit `Button` centres its content; for list rows (the wizard's file list) use a plain `<button>` with `minWidth: 0` + ellipsis, otherwise long paths get clipped and drift. Evidence: `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/ExportWizard/PreviewStep.tsx`.
- **2026-12-20** (Recurring Errors & Fixes) — closing a TanStack mutation's modal while it is pending unmounts the component and drops mutate-level `onSuccess` (no zip download, no message); keep the modal open while `isPending` or move the callback to the hook. Evidence: `.../CiTab/ExportWizard/ExportWizard.tsx`.
