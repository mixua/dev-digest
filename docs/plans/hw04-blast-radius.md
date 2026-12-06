# Development Plan: HW04 Blast Radius

> Produced by the `planner` subagent; approved decisions from Phase 0 baked in.

## Overview
Show reviewers "what else this PR may affect": changed symbols → who calls them (file:line) → HTTP endpoints/crons reachable through those callers. Pure read of the precomputed repo-intel index via one facade call — no LLM, no re-parsing. Delivered as `GET /pulls/:id/blast`, a Blast radius card on the PR Overview tab, and a real `devdigest_get_blast_radius` MCP tool returning the same map.

## Requirements
- R1: `server/src/modules/blast/` with service `getPrBlastRadius(workspaceId, prId)` calling `repoIntel.getBlastRadius` exactly once (+ `repoIntel.getIndexState` once), mapping via a pure function, validating with `BlastRadius` zod.
- R2: Pure `mapBlastResult` (spec 4.2): group callers by `viaSymbol`, endpoints/crons from `factsByFile`, drop callers in the symbol's own decl file, deterministic `summary`, degraded/reason passthrough.
- R3: Mapper unit test (table-driven, written FIRST) covering spec 4.3 cases.
- R4: `GET /pulls/:id/blast` thin route, response validated by `BlastRadius`, unknown PR → 404 with the spec message; route test (normal / degraded / unknown).
- R5: Additive optional `degraded` + `degraded_reason` on `BlastRadius`, identical in both brief.ts copies.
- R6: Facade bug: cap callers at `MAX_CALLERS_PER_SYMBOL` per `viaSymbol` (highest rank first), not globally.
- R7: Structured log line (prId, repoId, changedFiles.length, index source, indexStatus, degraded/reason, durationMs) — no file contents.
- R8: Client hook `useBlastRadius(prId)`.
- R9: Overview: Intent + Blast cards side by side (2 columns, wraps); Blast card = summary stats, per-symbol caller links (GitHub blob at head sha, line anchor), endpoint chips, cron chips, empty / degraded / loading / error states; labels from `blast.json`.
- R10: MCP `devdigest_get_blast_radius` replaces the stub: calls the route via the shared HTTP client, concise structured output, useful errors, spec annotations, server instructions updated.
- R11 (P3, optional): collapsible symbols, Resync button. Rank sort, separate cron chips, all labels from blast.json come free inside P1.

## Affected modules & contracts
- server: new `modules/blast/` (mapper, service, routes) registered in `modules/index.ts`; small fix in `modules/repo-intel/service.ts`.
- client: new hook `lib/hooks/blast.ts`; new card in `OverviewTab/`; props plumbed from `page.tsx`; `messages/en/blast.json` keys.
- mcp-server: `getBlast` in HTTP client, pure formatter `core/blast.ts`, real tool, index.ts instructions, README.
- **Contract change (user-approved, additive)** in both `server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`:
  ```ts
  export const BlastDegradedReason = z.enum(['flag_off','index_failed','index_partial','repo_too_large','no_data']);
  export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;
  // in BlastRadius:
  degraded: z.boolean().optional(),
  degraded_reason: BlastDegradedReason.optional(),
  ```
  Values must equal `DegradedReason` in `server/src/modules/repo-intel/types.ts`. `PrBrief.blast` stays valid (optional fields).

## Architecture
- Domain (pure): `blast/mapper.ts` — no I/O, no imports from other modules; facade types derived type-only from the composition root (`Awaited<ReturnType<Container['repoIntel']['getBlastRadius']>>`).
- Application: `blast/service.ts` — only `container.reviewRepo` (getPull, getPrFiles), `container.repoIntel`, `container.config.repoIntelEnabled`. No SQL, no LLM.
- Transport: `blast/routes.ts` — `getContext` → service; `schema: { params: IdParams, response: { 200: BlastRadius } }`.
- Client: card colocated in `OverviewTab/`; `import type` only from `@devdigest/shared`.
- MCP: tool (transport) → `core/blast.ts` (pure shaping) + `core/resolve.ts` → `http/client.ts`; wired in `index.ts`.

```mermaid
flowchart LR
  UI[OverviewTab BlastRadiusCard] -->|useBlastRadius| R[GET /pulls/:id/blast]
  MCP[devdigest_get_blast_radius] -->|client.getBlast| R
  R --> S[blast/service]
  S -->|getPull + getPrFiles| RR[container.reviewRepo]
  S -->|1x getBlastRadius + 1x getIndexState| RI[container.repoIntel]
  S --> M[blast/mapper pure]
  M --> Z[BlastRadius.parse]
```

### Mapping algorithm — `mapBlastResult(result, ctx): BlastRadius`
`ctx = { flagOn: boolean; indexStatus: IndexStatus | null; indexReason?: DegradedReason }`
1. `declFiles: Map<name, Set<file>>` from `result.changedSymbols` (a name may be declared in several changed files).
2. Callers per `viaSymbol`: drop if `declFiles.get(viaSymbol)?.has(caller.file)`; dedupe `file|symbol|line`; sort rank desc → file asc → line asc; map to `{ name: caller.symbol, file, line }`. No re-cap here (cap lives in the facade / constants.ts).
3. `downstream`: one entry per unique changed-symbol name; symbols without callers get empty arrays; a `viaSymbol` missing from changedSymbols is still emitted (defensive). `endpoints_affected` / `crons_affected` = sorted unique union of `factsByFile[f]` over the group's caller files (`[]` when `factsByFile` absent).
4. Order (P3 rank sort): `downstream` by group max caller rank desc → callers.length desc → symbol asc; `changed_symbols` (`{name,file,kind}`, dedup name+file) follow group order.
5. `summary`: `"<n> symbol(s) · <c> caller(s) · <e> endpoint(s) · <k> cron(s)"`, singular when 1; n = changed_symbols.length, c = Σ callers, e/k = unique across the map.
6. Degraded precedence (`resolveDegraded`, first match wins):
   1. `!ctx.flagOn` → `flag_off`
   2. `result.degraded && result.reason && result.reason !== 'no_data'` → `result.reason`
   3. `indexStatus === 'failed'` → `index_failed`
   4. `indexStatus === 'partial'` → `index_partial` (data kept)
   5. `result.degraded` → `ctx.indexReason ?? result.reason ?? 'no_data'`
   6. else `degraded: false`, no reason.

## Tasks (DAG: T1 ∥ T2 → T3 ∥ T4 ∥ T5 → T6 optional)

### T1 — contract + mapper (test first) · server · backend
- Add `BlastDegradedReason` + optional fields to BOTH brief.ts copies (byte-identical).
- Write `server/test/blast-mapper.test.ts` FIRST (red), table-driven: (1) 2 symbols, 6 callers 4+2 → 2 groups, sorted; (2) endpoints/crons union across group files, no dups; (3) caller in decl file dropped (incl. name declared in 2 files); (4) symbol without callers → empty arrays; (5) empty result + facade `no_data` + index `partial` → `index_partial`; (6) summary unique counts + singular forms; (7) precedence table; (8) duplicate caller rows deduped. Each case asserts `BlastRadius.parse(out)`.
- Implement `server/src/modules/blast/mapper.ts` until green.
- Owned: both brief.ts, `blast/mapper.ts`, `test/blast-mapper.test.ts`. Skills: zod, typescript-expert, onion-architecture.
- Acceptance: mapper + `shared-contracts-sync` tests pass; `diff` of brief.ts copies empty; typecheck server + client.

### T2 — facade per-symbol cap · server · backend
- In `tryPersistentBlast` replace `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` with a per-`viaSymbol` counter after the rank sort; build `callerFiles` for `getFileFacts` from the capped list.
- `server/test/repo-intel-blast-cap.test.ts` (style of `repo-intel-facade-degraded.test.ts`): 25 callers for `a`, 3 for `b` → `a` keeps top-20 ranks, `b` keeps 3, `degraded:false`.
- Owned: `repo-intel/service.ts`, the new test. Acceptance: tests pass; no literal 20.

### T3 — service + route + it-test · server · backend (after T1)
- `blast/service.ts` `BlastService.getPrBlastRadius(workspaceId, prId)`: getPull (404 `PR <id> not found; list PRs via GitHub MCP / gh pr list, then pass DevDigest PR id`) → getPrFiles → `Promise.all([getBlastRadius, getIndexState])` → `BlastRadius.parse(mapBlastResult(...))` → `req.log.info({prId, repoId, changedFiles, indexSource, indexStatus, degraded, reason, callers, durationMs}, 'blast: read precomputed index (no parse, no LLM)')`.
- `blast/routes.ts` `GET /pulls/:id/blast`; register in `modules/index.ts`.
- `server/test/blast.it.test.ts`: (a) full → 200, parse ok, facade called once with PR paths; (b) partial → `index_partial`; (c) unknown → 404 with `gh pr list`; zero LLM calls.
- Owned: `blast/service.ts`, `blast/routes.ts`, `modules/index.ts`, `test/blast.it.test.ts`.

### T4 — client hook + card · client · ui (after T1)
- `lib/hooks/blast.ts` `useBlastRadius(prId)` (`["blast", prId]`), export from `hooks/index.ts`.
- `OverviewTab/blast.utils.ts` (counts + reason list), `BlastSymbolRow.tsx` (symbol, `callerCount`, caller `MonoLink` → `githubBlobUrl(repoFullName, headSha, file, line)` new tab, endpoint chips `--info`, cron chips `--warn`, `noCallers`), `BlastRadiusCard.tsx` (stats row, degraded warn banner `role="status"` with reason, skeleton loading, error, `noDownstream`, list).
- `OverviewTab.tsx` grid (Intent | Blast, `auto-fit minmax(340px,1fr)`), new props `repoFullName`, `headSha`, `repoId`; pass from `page.tsx`.
- `blast.json`: `callerCount` ICU plural; add `sectionLabel`, `error`, `noCallers`, `degraded.label`, `degraded.reason.*`, `resync`.
- `BlastRadiusCard.test.tsx` (RTL): stats, link href `…/blob/<sha>/src/api/index.ts#L23` + `target=_blank`, chips, no-callers; degraded banner.

### T5 — MCP tool · mcp-server (after T1)
- `http/client.ts` `getBlast(pullId)`; pure `core/blast.ts` `shapeBlast` → `{ pr, summary, degraded, degraded_reason?, warning?, downstream: [{ symbol, callers: ["file:line (name)"], endpoints, crons }] }`; warning when degraded: `Index incomplete (<reason>) … POST /repos/<repoId>/resync, then retry.`
- `tools/get-blast-radius.ts`: name `devdigest_get_blast_radius`; description starts "Use to see what else a PR may affect: changed symbols, their callers (file:line), and impacted HTTP endpoints/crons, from the precomputed repo index. No LLM, read-only." + args/returns; input `{ repo, pr }` (same as get_findings); annotations `readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false`; 404 → guidance error; degraded is not `isError`.
- `index.ts`: server `instructions` mention blast radius; README tool row.
- Acceptance: typecheck; no `console.log` in src; `pnpm call` matches UI summary; unknown PR → isError with guidance; Inspector shows annotations.

### T6 — optional P3 · client (after T4)
- Resync button in degraded banner (`useResyncRepoIntel`, invalidate `["blast", prId]`); collapsible symbol rows (`aria-expanded`); tests.
- Not planned: Graph view, Prior PRs.

## Testing
- server unit: `blast-mapper`, `repo-intel-blast-cap`, `shared-contracts-sync`; it: `blast.it.test.ts`.
- client: `BlastRadiusCard.test.tsx`; live page check (no Next 500).
- MCP: typecheck, stdout-clean, `pnpm call`, MCP Inspector, Claude Code `/mcp` + "blast radius for PR #N".
- Commands: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test` · `cd client && pnpm typecheck && pnpm test` · `cd mcp-server && pnpm typecheck` · `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts`.

## Risks
- brief.ts drift → single owner (T1) + sync test + diff.
- Caller in its own decl file → per-name decl-file set; test case 3.
- Duplicate endpoints → Set unions; cases 2, 6.
- Unknown PR → 404 with guidance; MCP maps to guidance error.
- Partial index → facade says not degraded; precedence rule 4 flags `index_partial`, data kept.
- Fallback path has no `factsByFile` → per-symbol endpoints empty; always flagged degraded.
- Client value import from shared → Next 500; type-only imports + live check.
