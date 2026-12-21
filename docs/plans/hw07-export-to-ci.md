# Implementation Plan: Export to CI (HW07 feature B)

## Overview
Wire the existing stubs (`agent-runner` bundle, `eval-ci.ts` contracts, `ci_installations`, `agent_runs.source='ci'`, `ExportWizardSteps`, `messages/en/ci.json`) into one feature: a 4-step Export Wizard that commits a self-contained, hardened GitHub Actions workflow plus the agent manifest/skills/runner to `devdigest/ci` as a PR (or a zip), a pull-based `POST /ci/refresh` ingest that validates Actions artifacts into `agent_runs`, and two screens (agent CI tab, global CI Runs page). Source: `specs/export-to-ci.md` (SPEC-2026-12-18-export-to-ci, approved).

## Execution mode
multi-agent (parallel) — set by the user in the request: at most 5 `implementer` agents per wave (Sonnet, via `run-plan`), non-overlapping `Owned paths`, explicit DAG. Implementers write **no** `*.test.ts(x)` files; tests come later from `test-writer` using the "Observable check" column of the traceability table.

## Requirements (verified)
Requirements are AC-1 … AC-47 of `specs/export-to-ci.md`, taken verbatim as input (not restated here — read the spec section by AC-ID). Grouping:
- R1 CI tab (AC-1 … AC-5)
- R2 Export Wizard + export/zip (AC-6 … AC-25)
- R3 Generated workflow and its security (AC-26 … AC-33)
- R4 Ingest via authenticated pull (AC-34 … AC-42)
- R5 CI Runs page (AC-43 … AC-45)
- R6 Shared contract + no secrets (AC-46, AC-47)
- R7 User constraints for this plan: T1 = `yaml` dependency only; action SHAs resolved at plan time; migration via `db:generate` only; do-not-touch list (below); simplicity / reuse.

Do-not-touch (any task that edits these is wrong): `agent-runner/**`, `reviewer-core/**`, `client/src/app/multi-agent-review/**`, multi-agent service/routes, the PR page and its picker, `client/src/vendor/ui/nav.ts`, `client/src/vendor/ui/**` in general, `client/src/lib/api.ts`, `client/src/lib/hooks/index.ts`, `server/src/vendor/shared/contracts/trace.ts`, `server/src/db/migrations/**` by hand, this repo's `.github/workflows/**`.

## Resolved action SHA pins (AC-32) — resolved 2026-12-18 with `gh api`
`gh api repos/<o>/<r>/releases/latest` → tag; `gh api repos/<o>/<r>/git/ref/tags/<tag>` → `object.type = commit` for all three (lightweight tags, no dereference needed):
```
actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
```
These exact three lines go into `server/src/modules/ci/workflow.ts` (T5) as constants. Re-check command (main session, before merge): `gh api repos/actions/checkout/git/ref/tags/v7.0.1 --jq .object.sha` (same for the other two).

## Runner behaviour (read from `agent-runner/src/**`, cannot be edited) → what the workflow must do
| Runner fact (file) | Consequence for the generated workflow / ingest |
|---|---|
| Reads **all** `.devdigest/agents/*.yaml|*.yml`, sorted; **any invalid manifest fails the whole run** (`manifest.ts:findManifestPaths`, `loadManifests`) | Two agents in one repo works (spec edge case). Legacy foreign manifests that don't satisfy `AgentManifest` make every run fail — stronger than the spec's "duplicate reviews" note (see Gaps G2). |
| Env: `OPENROUTER_API_KEY`, `GITHUB_TOKEN`, `GITHUB_REPOSITORY` (Actions default), `PR_NUMBER` (**must be set**), `GITHUB_EVENT_PATH` (default), `DEVDIGEST_POST_AS` (`github_review`\|`pr_comment`\|`none`, default `github_review`), optional `DEVDIGEST_DIR`, `DEVDIGEST_RESULT_PATH` (`index.ts`, `context.ts`) | Spec's `DEVDIGEST_POST_AS` name matches. Workflow sets `PR_NUMBER`, `GITHUB_TOKEN`, `OPENROUTER_API_KEY`, `DEVDIGEST_POST_AS` via `env:`. |
| Writes `devdigest-result.json` = **JSON array** of `CiResultArtifact`, one per manifest, `version: "1"` (`run.ts` step 6, `artifact.ts`) | Ingest parses an array (bare object accepted as 1-element per AC-36). |
| Exit 1 iff any gate triggered; artifact written **before** posting (`run.ts` steps 6–8) | Gate fail → conclusion `failure` + artifact present → AC-37 `blocked`. |
| Hard fail (bad manifest, LLM error, diff fetch, **posting error**) → exit 1, artifact only if failure happened after step 6 (`run.ts` catch) | Posting failure after step 6 leaves an artifact + red check (see Gaps G1). |
| Fetches the PR diff via REST with `GITHUB_TOKEN`; strips `.devdigest/**` + workflow from the diff (`run.ts` step 3) | Base-commit checkout (D-5) is sufficient; no PR code needed. |
| `dist/` = `index.js` (1.58 MB), `300.index.js`, `package.json` (`{"type":"module"}`) | All three must be exported under `.devdigest/runner/` (ESM needs the `package.json`). `dist/` is committed (`.gitignore` exception). |

## Open questions & recommendations
- Q1: CI Fail-on in the wizard vs. the agent. AC-6 says closing persists nothing, AC-15 says the manifest is serialized from the agent and "Out of date" compares against the agent's current manifest. → default: the wizard's Configure **Fail CI on** is wizard state only; the manifest uses `input.ci_fail_on ?? agent.ci_fail_on`; if the user exports a value different from the agent's, the installation shows "Out of date" until the agent's Fail CI on (CI tab, AC-4) matches. No write-through, no side effects.
- Q2: Zip delivery (AC-23). The browser has no zip library and `client/package.json` is not B-owned. → default: the server builds the zip with the already-installed `fflate` and returns it in the export response as an additive field `CiExport.zip: { name, base64 } | null`; the client turns it into a Blob download. No new dependency.
- Q3: `POST /agents/:id/export-ci` also exists as "PATCH /agents/:id" in AC-4 / Cross-module text — the codebase has **`PUT /agents/:id`** (`server/src/modules/agents/routes.ts:110`, hook `useUpdateAgent`). → default: use the existing PUT; no new route.
- Q4: GitHub's `GITHUB_TOKEN` cannot submit an **APPROVE** review unless the repo setting "Allow GitHub Actions to create and approve pull requests" is on; the runner posts `APPROVE` for clean PRs and then exits 1 on the 422 (G1). → default: add one line to the PR body and the success "next steps": "If you post as GitHub review: enable Settings → Actions → General → Allow GitHub Actions to create and approve pull requests (or choose PR comment)." Text-only, no behaviour change.
- Rec R-a (default on): the workflow validator (AC-24) additionally rejects `${{` inside any `run:` (AC-31) — the security table says user edits must not reintroduce *any* hole; one regex, generator never trips it.
- Rec R-b: the `ci_runs` stub table stays unused (D-3); do not add code for it.
- Rec R-c: preview makes **no** GitHub call (spec NFR allows repo metadata, but preview doesn't need it) — preview works without a token and stays < 2 s. Repo metadata is fetched at export only.
- Rec R-d (simplicity): preview/export responses carry runner **stats**, not the 1.6 MB runner contents (`CiPreview.runner = {files, bytes}` already in the spec); contents only go into the commit and the zip.
- Flag (over-engineering avoided): no new container getters, no new port besides additive `GitHubClient` methods, no background scheduler, no separate zip endpoint, no second manifest schema, no use of `ci_runs`.

## Gaps / risks vs. spec and runner (runner is frozen — workflow/ingest adapt)
- G1 **APPROVE via `GITHUB_TOKEN` fails by default** → clean PRs go red with post-as `github_review` (runner throws on the 422 after writing the artifact). Ingest still records `passed` (artifact present). Mitigation: Q4 text; demo uses the repo setting or `pr_comment`. Proper fix (runner: fall back to COMMENT) is a separate agent-runner PR — out of scope.
- G2 **Invalid legacy manifests fail every run**, not just "duplicate reviews" (`loadManifests` throws on any invalid file). The AC-17/AC-19 note tells the user to delete them; Install-step text should say "…to avoid duplicate or failing reviews" (wording only, T6).
- G3 **Secret-missing run vs. AC-38.** A naive `if: always()` upload would ship `devdigest-run.json` + manifests without `devdigest-result.json`, which AC-36 would count as `rejected` instead of the `failed` row the spec expects (edge case "Secret not added yet"). Fix in the generator: metadata + upload steps run with `if: always() && steps.base.outputs.present == 'true' && hashFiles('devdigest-result.json') != ''`. A run with no result file then has no artifact → AC-38 `failed` row.
- G4 **AC-30 ordering.** The "runner present on base" check must come **before** the secret preflight, or the export PR itself (no runner on base, secret maybe unset) goes red instead of "notice + success".
- G5 `RunTrace` (`trace.ts`, not B-owned) has `config.model: string` (non-null) and no `ci` block. CI traces are written as a module-local `CiRunTrace` type (RunTrace fields + `ci: CiRunProvenance` + `manifest: 'ok'|'missing'`, `model`/`provider` nullable) into the same jsonb column. RunTraceDrawer is not used for CI runs (spec non-goal), so no reader breaks.
- G6 `countBlockers`/`gateTriggered` take `Finding[]`; the artifact has counts only. Ingest synthesises severity-only findings (`{severity}` × count, cast) and calls reviewer-core's `countBlockers` — keeps the "reviewer-core's deterministic gate" rule without re-implementing thresholds. One helper, one comment.
- G7 `commitFiles` sends file contents inline in `createTree`; the runner is 1.58 MB. Expected to fit GitHub's request limits, but untested. If it fails, the zip path still works; adapter change (blob uploads) would be a follow-up.
- G8 Workflow-scope detection: classic PAT → `x-oauth-scopes` header on `GET /repos` (preflight, no write). Fine-grained tokens have no header → fallback: map a commit/ref error whose message mentions `workflow` to `github_workflow_scope_missing`.
- G9 `listWorkflowRuns` by file name returns 404 until the workflow exists on the default branch → treat as "0 runs", **not** degraded.
- G10 Artifact zip headers declare sizes; a forged `originalSize` could under-report. Ceiling accepted: zip ≤ 1 MB pre-check (list `size_in_bytes`) + downloaded byte length check + per-entry `originalSize` filter + post-decompress length check.
- G11 Two agents with the **same name** exported to one repo collide on `agent` in the artifact (ingest matches by manifest name). Accepted; noted only.
- G12 Spec changes the `CiExportInput.triggers` default (drops `reopened`) — a non-additive change to an existing contract; nobody consumes `CiExportInput` today (grep), so the ripple is nil. Called out per contract rules.
- G13 `Modal` (`client/src/vendor/ui/kit/Modal.tsx`, not B-owned) has Escape but no focus trap. The wizard focuses its first control on open and returns focus to the trigger on close; a full focus trap would need a vendor/ui change — out of B's ownership, flagged for later.
- G14 CI rows have `pr_id = null`; any existing query that lists `agent_runs` by agent without filtering `source` may now include CI rows (e.g. agent stats). Not changed; verify visually in V2.

## Affected modules & contracts
- server: new `server/src/modules/ci/**`, one line in `server/src/modules/index.ts`; schema `server/src/db/schema/ci.ts` + CI columns in `server/src/db/schema/runs.ts`; generated migration; additive `GitHubClient` methods (`adapters.ts`, `adapters/github/octokit.ts`, `adapters/mocks.ts`); dependency `yaml`.
- client: `client/src/app/ci/**`, `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/**`, hook-up in `client/src/app/agents/[id]/page.tsx` + `AgentEditor/{AgentEditor.tsx,constants.ts}`, `client/src/lib/hooks/ci.ts`, `client/messages/en/ci.json`, `client/messages/en/agents.json`.
- Contracts (edit, both copies, additive except G12): `server/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/eval-ci.ts`.
- No container change (`container.github()`, `container.agentsRepo` already exist). No reviewer-core / agent-runner change.

## Architecture changes
```
server/src/modules/ci/
  slug.ts               pure   AC-16
  manifest.ts           pure   AC-15  (AgentManifest + yaml stringify + sha256)
  runner-bundle.ts      infra-ish fs read of agent-runner/dist (AC-21, AC-10)
  files.ts              pure   file-set assembly (AC-10)
  workflow.ts           pure   generator + SHA pin constants (AC-26..33)
  workflow-validate.ts  pure   AC-24 (+ Rec R-a)
  ingest-validate.ts    pure   artifact unzip/validate/verdict/trace build (AC-36,37,39,40)
  errors.ts             domain AppError codes
  repository.ts         infra  Drizzle: installations, CI runs, repos lookup
  mappers.ts            infra→contract row mappers
  export-service.ts     application: preview, export, listInstallations
  ingest-service.ts     application: refresh, listRuns
  routes.ts             transport
```
Onion: routes → services → (repository, pure helpers, `container.github()`, `container.agentsRepo`); only `repository.ts` touches `db/schema`/drizzle; services never import `adapters/**`. The runner dist path is resolved in `runner-bundle.ts` from `import.meta.url` (`../../../../agent-runner/dist`) with an injectable override for tests.

Client: `"use client"` components only where interactive (wizard, CI tab, CI Runs page with timers). `import type` only from `@devdigest/shared` (client INSIGHTS: value imports 500 in Next). Strings via `useTranslations("ci")`.

```mermaid
flowchart LR
  T1[T1 yaml dep] --> T5[T5 workflow gen+validate]
  T1 --> T7[T7 manifest/slug/files/bundle]
  T2[T2 contracts] --> T7
  T2 --> T8[T8 ingest-validate]
  T2 --> T9[T9 repository+mappers]
  T3[T3 schema] --> M1{{M1 db:generate + show SQL + migrate}}
  M1 --> T9
  T2 --> T10[T10 client hooks]
  T4[T4 GitHub port] --> T11
  T5 --> T11[T11 export-service]
  T7 --> T11
  T9 --> T11
  T4 --> T12[T12 ingest-service]
  T8 --> T12
  T9 --> T12
  T6[T6 i18n] --> T13[T13 CI Runs page]
  T10 --> T13
  T6 --> T14[T14 Export Wizard]
  T10 --> T14
  T11 --> T15[T15 routes + register]
  T12 --> T15
  T13 --> T16[T16 CI tab + hook-up]
  T14 --> T16
```

## Phased tasks

All server tasks: run in `server/`; acceptance always includes `pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` green (existing suites) unless stated. All client tasks: `cd client && pnpm typecheck && pnpm test` green. No task creates `*.test.ts(x)`.

### Wave 0 — dependency (alone)
- **T1 [AC-15, AC-24]**
  - **AC-IDs:** AC-15, AC-24 (enabler: YAML stringify/parse)
  - **Action:** `cd server && pnpm add yaml@^2.6.1` (same major as `agent-runner`). Nothing else.
  - **Module:** server · **Type:** backend
  - **Skills to use:** typescript-expert, security (A03 supply chain: well-known package)
  - **Owned paths:** `server/package.json`, `server/pnpm-lock.yaml`
  - **Depends-on:** none · **Risk:** low
  - **Known gotchas:** `yaml` already sits in `node_modules` transitively — it must still be a declared dependency. Use pnpm (not npm) in `server/`.
  - **Acceptance:** `grep '"yaml"' server/package.json` shows it under `dependencies`; `git diff --name-only` = exactly the two owned files; `cd server && pnpm typecheck` green.

### Wave 1 — contracts, schema, port, workflow, i18n (5 parallel)
- **T2 [AC-15, AC-18, AC-23, AC-36, AC-39, AC-41, AC-43, AC-46]**
  - **AC-IDs:** AC-15, AC-18, AC-23, AC-36, AC-39, AC-41, AC-43, AC-46
  - **Action:** Edit `eval-ci.ts` (both copies; API shapes byte-identical; `AgentManifest` server copy only). Additive:
    - `AgentManifest` + `version: z.number().int().optional()` (server only).
    - New `CiTrigger = z.enum(['opened','synchronize','reopened'])`, `CiPostAs = z.enum(['github_review','pr_comment','none'])`, `CiInstallationStatus = z.enum(['pr_open','manual','active'])`, `CiVerdict = z.enum(['passed','blocked','failed'])`.
    - `CiExportInput`: `post_as: CiPostAs.default('github_review')`, `triggers: z.array(CiTrigger).min(1).default(['opened','synchronize'])` (G12 callout in a one-line comment), `ci_fail_on: CiFailOn.optional()`, `workflow_override: z.string().max(65536).optional()`; keep `base` (ignored; base = repo default branch, D-9). Add `CiPreviewInput = CiExportInput.omit({ action: true, workflow_override: true })` + `*Body` input types.
    - `CiPreview = { files: CiFile[], runner: { files: int, bytes: int }, workflow_generated: string }`.
    - `CiInstallation` extended: `status`, `pr_url: string|null`, `workflow_version`, `manifest_hash`, `out_of_date: boolean`, `triggers: CiTrigger[]`, `post_as`, `ci_fail_on`, `last_run: { verdict: CiVerdict, ran_at } | null`.
    - `CiExport` + `zip: { name: string, base64: string } | null` (Q2).
    - `CiRunMetadata = { commit_sha: /^[0-9a-f]{40}$/, repository_id: int, run_id: int, pr_number: int }`.
    - `CiRunProvenance` per spec Contracts.
    - `CiRun` extended additively with `repo`, `commit_sha`, `agent_id`, `verdict: CiVerdict`, `critical`, `warning`, `suggestion`, `duration_ms`, `error` (all `.nullish()` where the spec says optional); existing fields kept.
    - `CiRefreshResult = { ingested: int, rejected: {run_id: int, reason: string}[], degraded: boolean, message: string|null }`.
    - Client copy: add `CiFailOn` to the import from `./knowledge.js` (it exists there).
  - **Module:** server + client (contracts) · **Type:** backend
  - **Skills to use:** zod, typescript-expert
  - **Owned paths:** `server/src/vendor/shared/contracts/eval-ci.ts`, `client/src/vendor/shared/contracts/eval-ci.ts`
  - **Depends-on:** none · **Risk:** medium (shared contract; runner compiles against it)
  - **Known gotchas:** server INSIGHTS — two hand-maintained copies; AI edits can turn `'` delimiters into curly quotes (TS1127) — check `git diff`. `eval-contracts-parity.test.ts` compares listed eval blocks — don't reformat them.
  - **Acceptance:** `cd server && pnpm typecheck && pnpm verify:l06` green; `cd client && pnpm typecheck` green; `cd agent-runner && pnpm typecheck && pnpm test && pnpm build` green (AC-46); `grep -rn "AgentManifest = z.object" server/src client/src` → exactly 1 hit.

- **T3 [AC-18, AC-35, AC-37, AC-42]**
  - **AC-IDs:** AC-18, AC-35, AC-37, AC-42 (+ persistence for AC-2, AC-23, AC-38, AC-43)
  - **Action:** Edit Drizzle schema only.
    - `ci.ts` → `ciInstallations` add: `status` text enum `['pr_open','manual','active']` notNull default `'manual'`; `prUrl` text; `repositoryId` bigint (`mode: 'number'`); `workflowVersion` text; `manifestHash` text; `manifestName` text; `triggers` jsonb `$type<string[]>()` notNull default `[]`; `postAs` text enum notNull default `'github_review'`; `ciFailOn` text enum `['never','critical','warning','any']` notNull default `'critical'`; `updatedAt` timestamptz defaultNow notNull. Table-level `uniqueIndex` on `(agentId, repo)`. `installedAt` stays = first export (AC-35 "created after first export"); upsert must not overwrite it.
    - `runs.ts` → `agentRuns` add nullable: `ciInstallationId` uuid FK → `ciInstallations.id` `onDelete: 'set null'`; `ciRepo` text; `ciPrNumber` integer; `ciCommitSha` text; `ciRunId` bigint (`mode: 'number'` — run ids exceed int4); `ciRunAttempt` integer; `ciRunUrl` text; `ciVerdict` text enum `['passed','blocked','failed']`; `ciCritical`/`ciWarning`/`ciSuggestion` integer. Table extras: `uniqueIndex('agent_runs_ci_run_uq').on(ciInstallationId, ciRunId, ciRunAttempt)`, `index` on `ciInstallationId`, `index` on `(workspaceId, source, ranAt)`.
    - Leave `ciRuns` untouched (D-3).
  - **Module:** server · **Type:** backend
  - **Skills to use:** drizzle-orm-patterns, postgresql-table-design
  - **Owned paths:** `server/src/db/schema/ci.ts`, `server/src/db/schema/runs.ts`
  - **Depends-on:** none · **Risk:** medium (A also edits `runs.ts` → rebase conflict, expected)
  - **Known gotchas:** `runs.ts` → `ci.ts` import is fine (ci.ts imports only agents). Do NOT run `db:generate` in this task — M1 does. PG unique treats NULLs as distinct, so local rows (all CI columns null) never collide.
  - **Acceptance:** `cd server && pnpm typecheck` green; `git diff --name-only` = the two owned files.

- **T4 [AC-18, AC-20, AC-35, AC-36, AC-40, AC-41]**
  - **AC-IDs:** AC-18, AC-20, AC-35, AC-36, AC-40, AC-41
  - **Action:** Additive `GitHubClient` methods (no existing signature changes):
    ```ts
    export interface RepoMeta { id: number; fullName: string; defaultBranch: string; tokenScopes: string[] | null }
    export interface WorkflowRunMeta { id: number; attempt: number; repositoryId: number; event: string;
      conclusion: string | null; headSha: string; htmlUrl: string; createdAt: string;
      runStartedAt: string | null; updatedAt: string; prNumbers: number[] }
    export interface RunArtifactMeta { id: number; name: string; sizeInBytes: number; expired: boolean }
    getRepository(repo: RepoRef): Promise<RepoMeta>;
    listWorkflowRuns(repo: RepoRef, workflowFile: string, opts: { createdAfter: string; perPage: number }): Promise<WorkflowRunMeta[]>;
    listRunArtifacts(repo: RepoRef, runId: number): Promise<RunArtifactMeta[]>;
    downloadArtifact(repo: RepoRef, artifactId: number): Promise<Uint8Array>;
    ```
    Octokit: `repos.get` (`tokenScopes` from `x-oauth-scopes` header split on `,`, `null` if absent); `actions.listWorkflowRuns({workflow_id: file, status: 'completed', per_page, created: '>=' + createdAfter})` — **404 → `[]`** (G9); `actions.listWorkflowRunArtifacts`; `actions.downloadArtifact({archive_format: 'zip'})` → `new Uint8Array(data as ArrayBuffer)`. Wrap each in existing `withRetry(withTimeout(...))`. Errors propagate with `.status` (service maps them).
    Mock (`MockGitHubClient`): options `repo?: RepoMeta`, `runs?: WorkflowRunMeta[]`, `artifacts?: Record<number, RunArtifactMeta[]>`, `artifactZips?: Record<number, Uint8Array>`, `failOn?: Partial<Record<'getRepository'|'listWorkflowRuns'|'downloadArtifact'|'commitFiles'|'openPullRequest', Error>>`; record calls in public arrays (`commits`, `openedPrs`, `downloads`) so tests can assert "exactly one commit on `devdigest/ci`" (AC-18) and "0 GitHub writes" (AC-23).
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture (port recipe), typescript-expert, security
  - **Owned paths:** `server/src/vendor/shared/adapters.ts`, `server/src/adapters/github/octokit.ts`, `server/src/adapters/mocks.ts`
  - **Depends-on:** none · **Risk:** medium
  - **Known gotchas:** server INSIGHTS port recipe — interface + adapter + mock together or typecheck fails. `withRetry` retries only 429/5xx. Never log the token; Octokit errors redact `authorization`, still log only `message`/`status`. `vendor/shared/adapters.ts` is a shared file: additive only (spec Ownership, user-decided).
  - **Acceptance:** `pnpm typecheck` + unit suite green; `git diff server/src/vendor/shared/adapters.ts` shows only added lines (`git diff --stat` deletions = 0 for that file).

- **T5 [AC-24, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-47]**
  - **AC-IDs:** AC-24, AC-26 … AC-33, AC-47
  - **Action:** Two pure files.
    - `workflow.ts`: constants `WORKFLOW_PATH = '.github/workflows/devdigest-review.yml'`, `WORKFLOW_FILE = 'devdigest-review.yml'`, `ARTIFACT_NAME = 'devdigest-result'`, `ALLOWED_SECRETS = ['OPENROUTER_API_KEY','GITHUB_TOKEN']`, the three pinned `uses` strings above; `generateWorkflow({ triggers, postAs }): string` returning **exactly** this template (triggers list and `DEVDIGEST_POST_AS` value substituted; everything else literal):
      ```yaml
      # Generated by DevDigest. Reviews PRs with the agents in .devdigest/agents/ (base-branch copy).
      name: DevDigest Review
      on:
        pull_request:
          types: [opened, synchronize]
      permissions:
        contents: read
        pull-requests: write
      concurrency:
        group: devdigest-review-${{ github.event.pull_request.number }}
        cancel-in-progress: true
      jobs:
        review:
          name: DevDigest Review
          if: github.event.pull_request.head.repo.full_name == github.repository
          runs-on: ubuntu-latest
          timeout-minutes: 10
          steps:
            - name: Check out base commit (never PR code)
              uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
              with:
                ref: ${{ github.event.pull_request.base.sha }}
                persist-credentials: false
            - name: Check DevDigest is on the base branch
              id: base
              run: |
                if [ -f .devdigest/runner/index.js ]; then
                  echo "present=true" >> "$GITHUB_OUTPUT"
                else
                  echo "::notice::DevDigest is not on the base branch yet — merge the setup PR first"
                  echo "present=false" >> "$GITHUB_OUTPUT"
                fi
            - name: Check OPENROUTER_API_KEY
              if: steps.base.outputs.present == 'true'
              env:
                OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
              run: |
                if [ -z "$OPENROUTER_API_KEY" ]; then
                  echo "::error::OPENROUTER_API_KEY is not set. Add it in Settings → Secrets and variables → Actions."
                  exit 1
                fi
            - name: Set up Node
              if: steps.base.outputs.present == 'true'
              uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
              with:
                node-version: 22
            - name: Run DevDigest review
              if: steps.base.outputs.present == 'true'
              env:
                OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
                GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
                PR_NUMBER: ${{ github.event.pull_request.number }}
                DEVDIGEST_POST_AS: github_review
              run: node .devdigest/runner/index.js
            - name: Write run metadata
              if: always() && steps.base.outputs.present == 'true' && hashFiles('devdigest-result.json') != ''
              env:
                COMMIT_SHA: ${{ github.event.pull_request.head.sha }}
                REPOSITORY_ID: ${{ github.repository_id }}
                RUN_ID: ${{ github.run_id }}
                PR_NUMBER: ${{ github.event.pull_request.number }}
              run: |
                node -e 'const e=process.env;require("fs").writeFileSync("devdigest-run.json",JSON.stringify({commit_sha:e.COMMIT_SHA,repository_id:Number(e.REPOSITORY_ID),run_id:Number(e.RUN_ID),pr_number:Number(e.PR_NUMBER)}))'
            - name: Upload result
              if: always() && steps.base.outputs.present == 'true' && hashFiles('devdigest-result.json') != ''
              uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
              with:
                name: devdigest-result
                path: |
                  devdigest-result.json
                  devdigest-run.json
                  .devdigest/agents/*.yaml
                include-hidden-files: true
                if-no-files-found: ignore
      ```
      Triggers are emitted in canonical order (opened, synchronize, reopened) filtered by selection.
    - `workflow-validate.ts`: `validateWorkflow(text): string[]` (empty = ok), using `yaml.parse` (YAML 1.2: `on` stays a string key; also accept a boolean `true` key defensively). Violations: not YAML / not an object; any trigger other than `pull_request` (string, array or object forms) or `types` ⊄ {opened, synchronize, reopened}; top-level `permissions` not exactly `{contents: read, pull-requests: write}`; any job-level `permissions`; any step `uses` not matching `^[^@\s]+@[0-9a-f]{40}$`; any `secrets.X` / `secrets['X']` reference (regex over raw text) with X ∉ ALLOWED_SECRETS; Rec R-a: any `run:` value containing `${{`. Each violation is a short human string.
  - **Module:** server · **Type:** backend
  - **Skills to use:** security, typescript-expert
  - **Owned paths:** `server/src/modules/ci/workflow.ts`, `server/src/modules/ci/workflow-validate.ts`
  - **Depends-on:** T1 · **Risk:** high (security-critical; verified separately)
  - **Known gotchas:** AC-31: the only `${{` allowed are in `with:`, `env:`, `if:`, `concurrency.group` — never in `run:`. G3/G4 ordering is load-bearing; do not reorder steps. No secret value is ever an input to the generator (AC-47).
  - **Acceptance:** `cd server && pnpm exec tsx -e "import {generateWorkflow} from './src/modules/ci/workflow.ts'; import {validateWorkflow} from './src/modules/ci/workflow-validate.ts'; const w=generateWorkflow({triggers:['opened','synchronize'],postAs:'pr_comment'}); console.log(JSON.stringify(validateWorkflow(w)), w.includes('DEVDIGEST_POST_AS: pr_comment'), /run:[^\n]*\\$\\{\\{/.test(w))"` prints `[] true false`; same with `w.replace('pull_request:','pull_request_target:')` prints a non-empty violation list; typecheck green.

- **T6 [AC-1, AC-2, AC-3, AC-4, AC-6, AC-7, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-17, AC-20, AC-21, AC-24, AC-25, AC-43, AC-44, AC-45]**
  - **AC-IDs:** listed in header (all user-visible strings)
  - **Action:** Extend `client/messages/en/ci.json` (keep existing keys; add new ones) with every literal string from the ACs: CI tab ("CI deployment", "Active in {count} repos", "Update CI config", "Add to CI", "Add repository", "Fail CI on" + options Critical / Warning + / Any / Never + AC-4 help text, status labels "PR open" / "Manual install" / "Active", "Out of date", "No runs yet", "GitHub Actions"); wizard (title/subtitle, step labels, target cards + "coming soon", "Connect a repository first", AC-9 message, "Files to create", "bundled runner" ({count} files, {size}), "editable", "Reset to generated", trigger chips, post-as radios with AC-12 descriptions, AC-12 hint, AC-13 lock text, "Select at least one trigger", AC-17 install cards + legacy note (wording per G2: "…to avoid duplicate or failing reviews"), AC-20 fix text, AC-21 text, `workflow_insecure` heading, success state + next steps incl. Q4 line, "zip downloaded"); CI Runs (columns Time, Repository, PR, Commit, Agent, Verdict, Findings, Cost, Duration, Job; verdicts Passed / Blocked / Failed; "View in Actions"; "Set up CI for an agent"; "{count} runs rejected"; degraded banner). Add `"editor.tabs.ci": "CI"` to `client/messages/en/agents.json` (same nesting as existing `editor.tabs.*`).
  - **Module:** client · **Type:** ui
  - **Skills to use:** frontend-architecture
  - **Owned paths:** `client/messages/en/ci.json`, `client/messages/en/agents.json`
  - **Depends-on:** none · **Risk:** low
  - **Known gotchas:** a missing key renders the raw key silently (client INSIGHTS). Keep the old `publishDialog`/`runs.status` keys (harmless; removal is a separate cleanup).
  - **Acceptance:** `node -e "JSON.parse(require('fs').readFileSync('client/messages/en/ci.json'))"` and same for `agents.json` exit 0; `cd client && pnpm typecheck && pnpm test` green.

### Main-session gate M1 — migration (after T3, before T9)
- **M1 [AC-18, AC-35, AC-37]** — not an implementer task. In the main session: `cd server && pnpm db:generate` → show the generated `src/db/migrations/0016_*.sql` + journal/snapshot diff to the user → on approval `pnpm db:migrate` against `devdigest_ci` (DATABASE_URL in `server/.env`; never the main DB). No hand-written SQL. Acceptance: one new `0016_*.sql` containing the `ci_installations` columns, the unique `(agent_id, repo)` index, the `agent_runs` CI columns + `agent_runs_ci_run_uq`; `pnpm db:migrate` exits 0; `pnpm exec vitest run test/eval-migrations.it.test.ts` green. **Post-rebase note:** after A merges, drop this migration file + its journal entry + snapshot and regenerate (becomes `0017`).

### Wave 2 — pure core, persistence, client hooks (4 parallel)
- **T7 [AC-10, AC-15, AC-16, AC-21, AC-47]**
  - **AC-IDs:** AC-10, AC-15, AC-16, AC-21, AC-47
  - **Action:**
    - `slug.ts`: `slugify(name, fallback: 'agent'|'skill'): string` — NFKD, strip diacritics, lowercase, non `[a-z0-9]` runs → `-`, trim `-`, cut to 60 (re-trim), empty → fallback; `uniqueSlugs(names, fallback): string[]` adds `-2`, `-3` … within one export (respecting 60 chars).
    - `manifest.ts`: `buildManifest(agent: Agent, skillSlugs: string[], ciFailOn?: CiFailOn): { manifest: AgentManifest; yaml: string; hash: string }` — object `{ name, version, provider, model, system_prompt, skills, strategy, ci_fail_on }`, `yaml.stringify` (block scalars OK), `hash = sha256(yaml)` hex (`node:crypto`); assert `AgentManifest.parse(yaml.parse(text))` deep-equals the object (throw an internal error if not). Also `sha256(text)` helper exported.
    - `runner-bundle.ts`: `readRunnerBundle(dir = default): { files: CiFile[]; bytes: number }` — recursive read of `agent-runner/dist/**` as UTF-8, paths `.devdigest/runner/<rel>` (posix separators), `editable: false`; if `dist/index.js` missing → throw `RunnerBundleMissingError` (defined here; T11 maps it). Default dir from `fileURLToPath(new URL('../../../../agent-runner/dist/', import.meta.url))`.
    - `files.ts`: `buildFileSet({ agent, skills, options, runnerDir? }): { files: CiFile[]; runnerFiles: CiFile[]; runner: {files, bytes}; workflowGenerated: string; workflow: string; manifest }` — ordered: `.devdigest/agents/<slug>.yaml`, `.devdigest/skills/<skill-slug>.md` per **enabled** linked skill in link order (body verbatim), `.devdigest/memory.jsonl` (`''`), `.github/workflows/devdigest-review.yml` (`editable: true`; `workflow_override` if given else generated). Runner files returned separately (Rec R-d). Reads no secrets.
  - **Module:** server · **Type:** backend
  - **Skills to use:** zod, typescript-expert, security (path safety of slugs)
  - **Owned paths:** `server/src/modules/ci/slug.ts`, `server/src/modules/ci/manifest.ts`, `server/src/modules/ci/runner-bundle.ts`, `server/src/modules/ci/files.ts`
  - **Depends-on:** T1, T2, T5 · **Risk:** medium
  - **Known gotchas:** `AgentManifest.skills` transform normalizes `null` → `[]`; round-trip must compare post-parse. Agent `strategy` enum equals manifest enum. Build `agent-runner` first (`cd agent-runner && pnpm build`) or `readRunnerBundle` throws by design.
  - **Acceptance:** `cd server && pnpm exec tsx -e "import {slugify,uniqueSlugs} from './src/modules/ci/slug.ts'; console.log(slugify('../x','skill'), slugify('🔥','agent'), uniqueSlugs(['A b','a-b'],'skill').join(','))"` prints `x agent a-b,a-b-2`; `pnpm exec tsx -e "import {readRunnerBundle} from './src/modules/ci/runner-bundle.ts'; const r=readRunnerBundle(); console.log(r.files.map(f=>f.path).sort().join(','))"` lists `.devdigest/runner/300.index.js,.devdigest/runner/index.js,.devdigest/runner/package.json`; typecheck green.

- **T8 [AC-36, AC-37, AC-38, AC-39, AC-40, AC-47]**
  - **AC-IDs:** AC-36, AC-37, AC-38, AC-39, AC-40, AC-47
  - **Action:** `ingest-validate.ts` (pure, no I/O):
    - `unzipArtifact(zip: Uint8Array): { ok: true; entries: Map<string,string> } | { ok: false; reason: 'artifact_too_large' | 'artifact_unreadable' }` — reject `zip.byteLength > 1_048_576`; `fflate.unzipSync(zip, { filter: f => wanted(f.name) && f.originalSize <= 262_144 })` where wanted = `devdigest-result.json`, `devdigest-run.json`, `.devdigest/agents/*.y?ml`; any wanted entry with `originalSize > 262_144` → `artifact_too_large`; decode UTF-8; re-check decoded length.
    - `validateArtifact({ entries, run: WorkflowRunMeta, installation: { repositoryId, manifestName } }): { ok: true; entry: CiResultArtifact; meta: CiRunMetadata; manifest: { parsed: AgentManifest; hash: string } | null } | { ok: false; reason: string }` implementing AC-36 exactly, in order, with reasons `repository_mismatch`, `event_not_pull_request`, `metadata_invalid`, `commit_sha_mismatch`, `run_id_mismatch`, `pr_mismatch`, `result_invalid`, `agent_not_found`. JSON via `JSON.parse` in try/catch then `safeParse`; bare object → `[obj]`; empty array → `result_invalid`. Manifest = the `.devdigest/agents/*.yaml` whose `AgentManifest.safeParse(yaml.parse(...))` has `name === manifestName`, hash = `sha256(text)`; none → `null`.
    - `verdictFromCounts(entry, failOn): { blockers: number; verdict: 'passed'|'blocked' }` — G6: synthesize `{ severity: 'CRITICAL'|'WARNING'|'SUGGESTION' }` items per count, call reviewer-core `countBlockers` (cast with a one-line comment).
    - `buildCiTrace({ installation, run, meta, entry, manifest, workflowVersion, skills }): CiRunTrace` — module-local type (G5): `config { agent, version: manifest ? \`${manifest.parsed.version ?? '?'}+${hash.slice(0,7)}\` : null, provider|null, model|null, pr, source: 'ci' }`, `stats` from counts (tokens 0, grounding `'ci'`), empty `prompt_assembly`/`tool_calls`/`memory_pulled`/`specs_read`, `raw_output: ''`, one `log` line "Ingested from GitHub Actions run <id> attempt <n>", `manifest: 'ok'|'missing'`, `ci: CiRunProvenance` (commit, repository id + full name, run id, attempt, run URL, `runner_version` = `entry.version`, `manifest_hash`, `dependencies: { skills: manifest?.parsed.skills ?? [], workflow_version }`). Also `buildFailedTrace(...)` for AC-38 rows.
  - **Module:** server · **Type:** backend
  - **Skills to use:** zod (`parse-never-trust-json`, safeParse), security (untrusted artifact), typescript-expert
  - **Owned paths:** `server/src/modules/ci/ingest-validate.ts`
  - **Depends-on:** T1, T2 · **Risk:** high (trust boundary)
  - **Known gotchas:** never render/execute artifact content; only numbers + names leave this file. `run.prNumbers` may be empty (AC-36 allows). G10 ceiling.
  - **Acceptance:** `cd server && pnpm exec tsx -e "import {zipSync,strToU8} from 'fflate'; import {unzipArtifact} from './src/modules/ci/ingest-validate.ts'; console.log(unzipArtifact(zipSync({'devdigest-result.json':strToU8('x'.repeat(300000))},{level:9})).ok)"` prints `false`; typecheck green.

- **T9 [AC-1, AC-2, AC-18, AC-23, AC-35, AC-37, AC-38, AC-39, AC-42, AC-43]**
  - **AC-IDs:** listed in header
  - **Action:** `repository.ts` (`class CiRepository { constructor(db: Db) }`) — the only ci file touching `db/schema`:
    - `findConnectedRepo(workspaceId, fullName)` → row from `repos` (workspace-scoped) or undefined.
    - `upsertInstallation(values)` → `insert … onConflictDoUpdate({ target: [agentId, repo], set: {status, prUrl, repositoryId, workflowVersion, manifestHash, manifestName, triggers, postAs, ciFailOn, targetType, updatedAt: now} })` — never touches `installedAt`; returns row.
    - `listInstallationsForAgent(workspaceId, agentId)` (join `agents` for workspace scope) with `lastRun` (latest `agent_runs` per installation: verdict + ranAt; one grouped query or `DISTINCT ON`).
    - `listInstallationsForWorkspace(workspaceId)` → installation + agent workspace id.
    - `knownRunKeys(installationId)` → `Set<"runId:attempt">`.
    - `insertCiRuns(rows: { run: InsertAgentRun; trace: unknown }[]): Promise<number>` — one transaction; each `insert … onConflictDoNothing({ target: [ciInstallationId, ciRunId, ciRunAttempt] }).returning({id})`; trace inserted into `runTraces` only when a row came back; returns inserted count (AC-35 concurrency).
    - `markActive(installationId)`.
    - `listCiRuns(workspaceId, { agentId?, limit })` → `agent_runs` where `source='ci'` (+ agentId) left join `agents` for name, order `ranAt desc`, limit (20 / 100).
    - `mappers.ts`: `toCiInstallation(row, { outOfDate, lastRun })`, `toCiRun(row)` (verdict from `ciVerdict`, `github_url` = `ciRunUrl`, `status` = verdict, `source` = 'ci', legacy fields filled).
  - **Module:** server · **Type:** backend
  - **Skills to use:** drizzle-orm-patterns, onion-architecture, postgresql-table-design
  - **Owned paths:** `server/src/modules/ci/repository.ts`, `server/src/modules/ci/mappers.ts`
  - **Depends-on:** T2, T3, M1 · **Risk:** medium
  - **Known gotchas:** every query workspace-scoped (server INSIGHTS: cache-by-id leak) — installations have no `workspace_id`, scope through `agents.workspaceId`. `agent_runs.workspaceId` is required → take it from the agent row. `bigint mode:'number'` for run ids.
  - **Acceptance:** typecheck + unit suite green; `grep -n "drizzle-orm\|db/schema" server/src/modules/ci/*.ts` hits only `repository.ts` (and `mappers.ts` type-only imports, if any).

- **T10 [AC-5, AC-8, AC-25, AC-34, AC-44]**
  - **AC-IDs:** AC-5, AC-8, AC-25, AC-34, AC-44
  - **Action:** `client/src/lib/hooks/ci.ts` (`"use client"`, `import type` only from `@devdigest/shared`, `api` from `../api`):
    - `useCiInstallations(agentId)` → `['ci-installations', agentId]` GET `/agents/:id/ci-installations`.
    - `useAgentCiRuns(agentId)` → `['ci-runs', 'agent', agentId]`; `useCiRuns()` → `['ci-runs', 'all']` GET `/ci/runs`.
    - `useCiRefresh({ auto }: { auto: boolean })` → `useQuery({ queryKey: ['ci-refresh'], queryFn: () => api.post<CiRefreshResult>('/ci/refresh'), refetchInterval: auto ? 60_000 : false, refetchIntervalInBackground: false, refetchOnWindowFocus: false, staleTime: 0, retry: false })`; in a `useEffect` keyed on `dataUpdatedAt` invalidate `['ci-runs']` and `['ci-installations']` (client INSIGHTS: no side effects inside `queryFn`). Returns `{ data, isFetching, refetch }`. One request per mount; no interval when `auto` is false; TanStack pauses the interval while `document.hidden`.
    - `useCiPreview(agentId, input, enabled)` → `['ci-preview', agentId, input]` POST `/agents/:id/ci/preview`, `placeholderData: keepPreviousData`, `retry: false`.
    - `useExportCi(agentId)` mutation POST `/agents/:id/export-ci` → on success invalidate `['ci-installations', agentId]` and `['ci-runs']`.
    - `downloadZip(zip: { name, base64 })` helper (atob → Uint8Array → Blob → object URL → anchor click → revoke).
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, typescript-expert
  - **Owned paths:** `client/src/lib/hooks/ci.ts`
  - **Depends-on:** T2 · **Risk:** low
  - **Known gotchas:** do NOT add it to `lib/hooks/index.ts` (not B-owned) — consumers import `@/lib/hooks/ci`. Bodiless POST is fine (server ignores body).
  - **Acceptance:** `cd client && pnpm typecheck && pnpm test` green; `grep -n "^import {" client/src/lib/hooks/ci.ts | grep shared` → no value import from `@devdigest/shared`.

### Wave 3 — services and screens (4 parallel)
- **T11 [AC-2, AC-8, AC-9, AC-15, AC-18, AC-19, AC-20, AC-21, AC-22, AC-23, AC-24, AC-47]**
  - **AC-IDs:** listed in header
  - **Action:**
    - `errors.ts`: `AppError` instances/factories — `ci_provider_unsupported` 422 (AC-9 message), `github_not_configured` 422, `github_workflow_scope_missing` 422, `repo_not_found` 404, `runner_bundle_missing` 503 ("Run `cd agent-runner && pnpm build` first."), `workflow_insecure` 422 (`details: { violations }`); fix text from AC-20 in the message.
    - `export-service.ts` (`class CiExportService { constructor(container: Container, repo = new CiRepository(container.db), runnerDir?) }`):
      - `load(workspaceId, agentId)` → agent via `container.agentsRepo.getById` (404 if missing) + `linkedSkills` filtered `skill.enabled`; provider ≠ `openrouter` → `ci_provider_unsupported`.
      - `preview(ws, agentId, input: CiPreviewInput): CiPreview` — `buildFileSet`; map `RunnerBundleMissingError` → `runner_bundle_missing`; **no** DB write, **no** GitHub call (AC-8, Rec R-c).
      - `export(ws, agentId, input: CiExportInput): CiExport` — order: load → file set (with `workflow_override`) → `validateWorkflow(final)` non-empty → `workflow_insecure` → `findConnectedRepo` (missing → `repo_not_found`) → if `action==='files'`: `fflate.zipSync` over all files (incl. runner) → upsert installation `status:'manual'`, `prUrl:null`, `repositoryId:null` → return `{ installation, files, pr_url: null, zip: { name: \`devdigest-ci-${agentSlug}.zip\`, base64 } }`; GitHub never touched (AC-23). If `open_pr`: `gh = await container.github()` (`ConfigError` → `github_not_configured`) → `getRepository` (404 → `repo_not_found`; `tokenScopes` present and lacks `workflow` → `github_workflow_scope_missing`, G8) → `commitFiles({ branch: 'devdigest/ci', base: meta.defaultBranch, message: \`Add DevDigest CI review: ${agent.name}\`, files })` (error with status 403/404/422 whose message matches `/workflow/i` → scope error) → `findOpenPr(repo,'devdigest/ci') ?? openPullRequest({ title: \`Add DevDigest CI review: ${agent.name}\`, head: 'devdigest/ci', base: defaultBranch, body })` → only then upsert installation (`pr_open`, PR URL, repository id, `workflowVersion = sha256(final workflow)`, `manifestHash`, `manifestName = agent.name`, triggers, post_as, `ciFailOn = input.ci_fail_on ?? agent.ci_fail_on`). Any throw before upsert → no row (AC-20, AC-22). Retry naturally reuses the branch (commit on tip) and the open PR.
      - `prBody(...)`: AC-19 bullets verbatim + file list (non-runner paths + "bundled runner (N files)") + Q4 line.
      - `listInstallations(ws, agentId)`: rows + `out_of_date = buildManifest(agent, currentSkillSlugs).hash !== row.manifestHash` (Q1) + `last_run`.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, fastify-best-practices (error envelope), security, zod, typescript-expert
  - **Owned paths:** `server/src/modules/ci/errors.ts`, `server/src/modules/ci/export-service.ts`
  - **Depends-on:** T4, T5, T7, T9 · **Risk:** high
  - **Known gotchas:** services consume `container.github()` / `container.agentsRepo` only — never import `adapters/**` or another module's files (onion rule 6). `ConfigError` is thrown by `container.github()` when the token is missing. Never include the token or any secret in errors/logs (AC-47) — log `err.message` + `status` only. NFR: ≤ 10 GitHub calls besides blobs (getRepository 1 + commitFiles ~5 + findOpenPr 1 + openPullRequest ≤ 1).
  - **Acceptance:** typecheck + unit suite green; `grep -n "adapters/" server/src/modules/ci/export-service.ts` → no hits; `grep -n "secrets\.get\|GITHUB_TOKEN\|OPENROUTER" server/src/modules/ci/export-service.ts` → no hits.

- **T12 [AC-34, AC-35, AC-36, AC-37, AC-38, AC-40, AC-41, AC-42, AC-47]**
  - **AC-IDs:** listed in header
  - **Action:** `ingest-service.ts` (`class CiIngestService { constructor(container, repo = new CiRepository(container.db)) }`):
    - `refresh(workspaceId): CiRefreshResult` — `gh = await container.github()` (`ConfigError` → `{ ingested: 0, rejected: [], degraded: true, message: 'GitHub token not configured' }`). For each installation sequentially: try { `listWorkflowRuns(repo, WORKFLOW_FILE, { createdAfter: installedAt.toISOString(), perPage: 30 })` → drop known `runId:attempt` keys → for each new run: `event !== 'pull_request'` or `repositoryId !== installation.repositoryId` (when stored) → reject; `listRunArtifacts` → `devdigest-result` not expired; none → if `conclusion ∈ {failure, timed_out}` build a `failed` row (status `failed`, `ciVerdict 'failed'`, error `No result artifact (job <conclusion>)`, repo/PR/commit/url from run metadata, duration from timestamps, `buildFailedTrace`) else skip; `sizeInBytes > 1 MB` → reject `artifact_too_large` without download; else `downloadArtifact` → `unzipArtifact` → `validateArtifact` → reject or build `done` row (findings, blockers, verdict via `verdictFromCounts(entry, installation.ciFailOn)`, cost, duration, model/provider from manifest or null, CI fields, `agentId`, `workspaceId`, `prId: null`, `source: 'ci'`) + `buildCiTrace`. } catch (list/download error) { `degraded = true`, message = `${repo}: ${err.message}`; discard this installation's pending rows; continue }. After an installation's loop with no error: `insertCiRuns(rows)`; if inserted > 0 → `markActive`. Return totals.
    - `listRuns(ws, { agentId?, limit })` → `toCiRun[]`.
    - Logging: one `info` line per refresh with counts only.
  - **Module:** server · **Type:** backend
  - **Skills to use:** onion-architecture, security, typescript-expert
  - **Owned paths:** `server/src/modules/ci/ingest-service.ts`
  - **Depends-on:** T4, T8, T9 · **Risk:** high
  - **Known gotchas:** no endpoint accepts a payload (AC-34) — the service has no input besides workspaceId. Per-installation all-or-nothing, per-run all-or-nothing (spec Failure contract). NFR: ≤ 1 list call per installation, ≤ 1 download per new run (+1 artifact list). Run ids exceed int4.
  - **Acceptance:** typecheck + unit suite green; `grep -n "req.body\|body" server/src/modules/ci/ingest-service.ts` → no request-payload handling.

- **T13 [AC-5, AC-43, AC-44, AC-45]**
  - **AC-IDs:** AC-5, AC-43, AC-44, AC-45
  - **Action:** `client/src/app/ci/page.tsx` (`"use client"`; mirror `client/src/app/eval/page.tsx` shell: `AppShell` + crumb "CI Runs") + `client/src/app/ci/_components/CiRunsTable/{CiRunsTable.tsx,index.ts}` + `client/src/app/ci/_components/CiRunsView/{CiRunsView.tsx,index.ts}`.
    - `CiRunsTable({ runs, showAgent })`: columns per AC-43 (Agent hidden when `showAgent=false` for the CI tab, AC-5); PR `#N` → `https://github.com/<repo>/pull/<N>`; Commit 7 chars; Verdict as text badge (not colour only, a11y); Findings "c / w / s" or "—"; Cost `$0.00` or "—"; Duration `7.4s` or "—"; Job link "View in Actions" with `target="_blank" rel="noopener noreferrer"`, rendered only if URL starts with `https://github.com/`; time relative. Agent "—" when null.
    - `CiRunsView`: `useCiRefresh({ auto: true })` + `useCiRuns()`; header title/subtitle, "auto-refresh on", Refresh button (`refetch`, "Refreshing…" while `isFetching`); non-blocking warning banner when `degraded` with `message`; "{n} runs rejected" with reasons in `title` (hover); empty state (AC-45) with button linking `/agents`; loading/error states.
  - **Module:** client · **Type:** ui
  - **Skills to use:** next-best-practices, react-best-practices, frontend-architecture
  - **Owned paths:** `client/src/app/ci/**`
  - **Depends-on:** T6, T10 · **Risk:** low
  - **Known gotchas:** `import type` only from `@devdigest/shared` (value import 500s in Next). `toLocaleString('en-US')` for numbers. Use `var(--ok)` / `var(--crit)` / `var(--text-muted)` tokens. No nav edit (post-rebase P1).
  - **Acceptance:** `cd client && pnpm typecheck && pnpm test` green; with API :3201 + web :3200 running, `curl -s -o /dev/null -w '%{http_code}' http://localhost:3200/ci` → `200` and the page shows "CI Runs" (V2 Playwright).

- **T14 [AC-3, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-17, AC-20, AC-21, AC-23, AC-24, AC-25]**
  - **AC-IDs:** listed in header
  - **Action:** `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/ExportWizard/`:
    - `ExportWizard.tsx` (`"use client"`; props `{ agent, initial?: { repo, triggers, post_as }, onClose, returnFocusRef? }`) — `Modal` (title "Export to CI", subtitle with agent name) + `ExportWizardSteps` (`@devdigest/ui`) labels Target/Preview/Configure/Install; Back/Continue footer; state via `useReducer` in `useExportWizard.ts` (`step, repo, triggers, postAs, ciFailOn, editedWorkflow | null, result`); closing issues no request (AC-6); focus first control on open, return focus on close (G13).
    - `TargetStep.tsx`: GitHub Actions card selected + "recommended" + "Runs on pull_request events"; CircleCI/Jenkins/Generic CLI cards disabled with `aria-disabled="true"` + "coming soon"; repo `<select>` from `useActiveRepo().repos` defaulting to `activeRepo` (or `initial.repo`); no repos → Continue disabled + "Connect a repository first".
    - `PreviewStep.tsx`: `useCiPreview` (enabled from step 2 on; input = repo + triggers + post_as + ci_fail_on); "Files to create" list + "bundled runner" group (count, size); viewer shows contents read-only; workflow uses `Textarea` (monospace) with "editable" badge; "Reset to generated" clears `editedWorkflow`; API errors rendered by code (AC-9, AC-21).
    - `ConfigureStep.tsx`: trigger chips (`aria-pressed`) opened+synchronize on, reopened off; post-as radios with descriptions; Fail CI on select prefilled from agent; AC-12 hint; while `editedWorkflow !== null` triggers + post-as disabled with AC-13 text; zero triggers → Continue disabled + "Select at least one trigger". Changing options changes the preview query key → regenerated workflow/manifest (AC-13).
    - `InstallStep.tsx`: two option cards (Open a PR — recommended, text with repo/agent/N where N = `files.length + runner.files`; Copy files as a zip) + legacy note; Install → `useExportCi` with `{ repo, target:'gha', action, post_as, triggers, ci_fail_on, workflow_override: editedWorkflow ?? undefined }`; `zip` → `downloadZip`; error codes `github_not_configured` / `github_workflow_scope_missing` / `repo_not_found` show AC-20 fix text, `workflow_insecure` lists `details.violations`.
    - `SuccessState.tsx`: PR link (https://github.com/ only) or "zip downloaded"; next steps (add secret, merge, make `DevDigest Review` required, Q4 line).
    - `index.ts` barrel.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices (derive-don't-store, useReducer), frontend-architecture, next-best-practices, typescript-expert
  - **Owned paths:** `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/ExportWizard/**`
  - **Depends-on:** T6, T10 · **Risk:** medium
  - **Known gotchas:** client INSIGHTS — `import type` only from `@devdigest/shared`; derive the trigger/post-as option lists locally. Modal Escape handled by the shared `Modal`. Keep each component ≤ ~200 lines. `ApiError.code`/`details` come from `client/src/lib/api.ts`.
  - **Acceptance:** `cd client && pnpm typecheck && pnpm test` green; V2 Playwright walk reaches step 4 and shows N files.

### Wave 4 — wiring (2 parallel)
- **T15 [AC-1, AC-5, AC-8, AC-9, AC-20, AC-21, AC-24, AC-34, AC-43]**
  - **AC-IDs:** listed in header
  - **Action:** `server/src/modules/ci/routes.ts` (Fastify plugin, zod type provider, `getContext` for workspace, `IdParams`): `POST /agents/:id/ci/preview` (body `CiPreviewInput`) → `CiPreview`; `POST /agents/:id/export-ci` (body `CiExportInput`) → `CiExport`; `GET /agents/:id/ci-installations` → `CiInstallation[]`; `GET /agents/:id/ci-runs` → `listRuns({agentId, limit: 20})`; `GET /ci/runs` → `listRuns({limit: 100})`; `POST /ci/refresh` → **no body schema**, ignores any body (AC-34), → `CiRefreshResult`. Response schemas declared with the shared Zod contracts. Register `ci` in `server/src/modules/index.ts` (one import + one entry).
  - **Module:** server · **Type:** backend
  - **Skills to use:** fastify-best-practices, onion-architecture, zod
  - **Owned paths:** `server/src/modules/ci/routes.ts`, `server/src/modules/index.ts`
  - **Depends-on:** T11, T12 · **Risk:** low
  - **Known gotchas:** server INSIGHTS — bodiless POST reaches the schema as `null`; don't declare an optional body for `/ci/refresh`. Routes contain no logic/DB/SDK (onion). No upload/push route anywhere (AC-34).
  - **Acceptance:** typecheck + unit suite green; with the API on :3201: `curl -s -X POST localhost:3201/ci/refresh` returns JSON with keys `ingested,rejected,degraded,message`; `curl -s -X POST -H 'content-type: application/json' -d '{"repo":"x/y"}' localhost:3201/agents/<openai-agent-id>/ci/preview` → 422 `ci_provider_unsupported`.

- **T16 [AC-1, AC-2, AC-3, AC-4, AC-5]**
  - **AC-IDs:** AC-1 … AC-5
  - **Action:** `CiTab/{CiTab.tsx,InstallationRow.tsx,FailOnSelect.tsx,index.ts}` + hook-up: add `"ci"` to `VALID_TABS` in `client/src/app/agents/[id]/page.tsx`; add `{ key: "ci", labelKey: "editor.tabs.ci", icon: <existing icon, e.g. "GitPullRequest"> }` after evals in `AgentEditor/constants.ts`; render `{tab === "ci" && <CiTab agent={agent} />}` in `AgentEditor.tsx`.
    - `CiTab`: header "CI deployment" + "Active in N repos" (count `status==='active'`), Update CI config (disabled with 0 installations; opens wizard with first installation's settings), Add to CI; `FailOnSelect` (4 options → `useUpdateAgent().mutate({ id, patch: { ci_fail_on } })`, help text AC-4); installation rows; "Add repository" tile; `CiRunsTable runs={useAgentCiRuns} showAgent={false}` (import from `@/app/ci/_components/CiRunsTable`); `useCiRefresh({ auto: false })` → exactly one refresh per mount (AC-5).
    - `InstallationRow`: `owner/name`, "GitHub Actions", status label (+ PR link when `pr_open`, https://github.com/ only), `workflow_version.slice(0,7)`, "Out of date" badge, last run verdict + relative time or "No runs yet", update action → wizard prefilled.
  - **Module:** client · **Type:** ui
  - **Skills to use:** react-best-practices, frontend-architecture, next-best-practices
  - **Owned paths:** `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/CiTab.tsx`, `.../CiTab/InstallationRow.tsx`, `.../CiTab/FailOnSelect.tsx`, `.../CiTab/index.ts`, `client/src/app/agents/[id]/page.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx`, `client/src/app/agents/[id]/_components/AgentEditor/constants.ts`
  - **Depends-on:** T13, T14 · **Risk:** low
  - **Known gotchas:** the edit to `page.tsx` is one string in `VALID_TABS`, `AgentEditor.tsx` one import + one line, `constants.ts` one entry — nothing else (A never touches these; spec Ownership). Existing `AgentEditor.test.tsx` must stay green. Icon name must exist in `IconName`.
  - **Acceptance:** `cd client && pnpm typecheck && pnpm test` green; `http://localhost:3200/agents/<id>?tab=ci` renders the CI tab (V2).

### Post-rebase steps (after A merges; main session, not tasks now)
- P1 [AC-43]: add `{ key: "ci", label: "CI Runs", icon: <A's choice>, href: "/ci" }` into A's GLOBAL group in `client/src/vendor/ui/nav.ts` (+ `nav.test.ts` expectation if it enumerates items).
- P2: drop B's `0016_*.sql` + its journal entry + snapshot, `cd server && pnpm db:generate` (→ `0017`), show SQL, `pnpm db:migrate`.
- P3: resolve only `runs.ts`, `vendor/shared/index.ts` (both copies), journal/snapshots; rerun all of *Verification*; `git diff --name-only hw-base...feat/export-to-ci` lists only B-owned + shared files.

## Testing strategy
Implementers add no tests. `test-writer` (later) writes them from the "Observable check" column below:
- server unit (hermetic): slug table, manifest round-trip + hash, workflow generator over all 7 trigger subsets × 3 post-as, validator table, ingest-validate table (each reason), verdict, export-service with `MockGitHubClient` (one commit on `devdigest/ci`, no default-branch write, PR-fail → no row → retry → one PR one row, zip → 0 GitHub calls), ingest-service (2 known + 1 new, degraded isolation, conclusions), AC-47 secret-leak test with fake secret values in the mock `SecretsProvider`.
- server it (`*.it.test.ts`, testcontainers): stored `agent_runs` row + `run_traces` (AC-37, AC-39), unique key under concurrent refresh (AC-35), status → active (AC-42), installation upsert (AC-18).
- client (vitest + RTL): CI tab (0/2 installations, statuses, Fail CI on PUT), wizard (steps, disabled cards, edit/reset, lock, zero triggers, install text, success), CI Runs (verdicts, empty, degraded, fake timers + `document.hidden`).
- Commands: see *Verification*.

## Verification (main session, after Wave 4)
- V1 server: `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test && pnpm verify:l06`
- V1 client: `cd client && pnpm typecheck && pnpm test`
- V1 agent-runner (AC-46 parity, read-only package): `cd agent-runner && pnpm typecheck && pnpm test && pnpm build` — then `git status agent-runner` must show no changes (rebuild output identical or reverted).
- V1 harness: `cd evals && pnpm eval:quality`
- V1 SHA pins: the three `gh api repos/<o>/<r>/git/ref/tags/<tag> --jq .object.sha` match `workflow.ts`.
- V2 Playwright (web **:3200**, API **:3201**, DB `devdigest_ci`; never touch :3000/:3001 or A's :3100/:3101): open `/agents/<openrouter-agent>?tab=ci` → CI tab renders, Fail CI on persists after reload; Add to CI → walk Target → Preview (5 entries + runner group for a 2-skill agent; edit workflow → Configure locked → Reset) → Configure (defaults, hint, zero-trigger disable) → Install (N files text); choose zip → file `devdigest-ci-<slug>.zip` downloaded, installation row "Manual install" without reload; open `/ci` → empty state or rows, Refresh shows "Refreshing…". Check browser console for Next bundling errors.
- V3 security review: `security-reviewer` on `server/src/modules/ci/**` + generated workflow (Workflow security table), and AC-47 grep of a generated zip: `unzip -p devdigest-ci-*.zip | grep -E "sk-or-|ghp_|github_pat_"` → no hits.
- V4 Demo B (user performs GitHub steps) per spec *Demo check B* 1–7.
- End of session: `/engineering-insights` for `server/INSIGHTS.md` and `client/INSIGHTS.md`.

## AC → task → observable check (traceability)
| AC | Tasks | Observable check (for test-writer / verification) |
|---|---|---|
| AC-1 | T16, T6, T9, T15 | CI tab component test with 0 and 2 installations; `?tab=ci` opens tab |
| AC-2 | T16, T11, T9, T6 | component test per status; out-of-date fixture (`out_of_date: true`) |
| AC-3 | T16, T14, T6 | 3 entry points open wizard (default repo / prefilled); no repo → disabled + text |
| AC-4 | T16, T6 | PUT `/agents/:id` with `ci_fail_on`; reload keeps value; help text shown |
| AC-5 | T16, T13, T10, T15 | agent runs table without Agent column, ≤ 20; exactly one `/ci/refresh` per mount |
| AC-6 | T14, T6 | modal title/subtitle/labels; Back keeps state; close → no request |
| AC-7 | T14, T6 | disabled cards not selectable, `aria-disabled="true"` |
| AC-8 | T11, T15, T14 | preview → no installation row, MockGitHub call count 0 |
| AC-9 | T11, T14, T15, T6 | 422 `ci_provider_unsupported`; message rendered |
| AC-10 | T7, T14, T6 | 2-skill agent preview lists 5 entries + runner group (3 files) |
| AC-11 | T14, T6 | only workflow editable; edit → reset restores generated |
| AC-12 | T14, T6 | default chips/radios/fail-on; hint text |
| AC-13 | T14, T6 | option change → new preview request; edited → controls disabled + text |
| AC-14 | T14, T6 | 0 triggers → Continue disabled + text |
| AC-15 | T7, T11, T9, T2 | serialize → yaml.parse → `AgentManifest.parse` deep-equal; hash compare |
| AC-16 | T7 | slug table: `../x`, emoji-only, duplicates, > 60 chars |
| AC-17 | T14, T6 | install cards text; N = files + runner files; legacy note |
| AC-18 | T11, T4, T9, T3, M1 | mock: 1 `commitFiles` with branch `devdigest/ci`; no call with default branch as `branch`; row fields |
| AC-19 | T11 | PR body snapshot contains each required sentence |
| AC-20 | T11, T4, T14, T15, T6 | mock errors → 422/404 codes; no installation row |
| AC-21 | T7, T11, T15, T6 | runner dir absent → 503 `runner_bundle_missing`, no files returned |
| AC-22 | T11 | `openPullRequest` throws → no row; retry → 1 PR, 1 row |
| AC-23 | T11, T14, T2 | unzip lists all paths; GitHub mock calls 0; status `manual` |
| AC-24 | T5, T11, T15, T14, T1 | validator table rejects `pull_request_target`, `issue_comment`, `@v4`, `permissions: write-all`, `secrets.FOO`; generated passes |
| AC-25 | T14, T10, T6 | success state; installations query invalidated (row visible without reload) |
| AC-26 | T5 | generator over all trigger subsets → only `pull_request` + selected types |
| AC-27 | T5 | parsed `permissions` deep-equals `{contents: read, pull-requests: write}`; no job-level permissions |
| AC-28 | T5 | job `if` equals the same-repo expression |
| AC-29 | T5 | preflight step text + `exit 1`; env from `secrets.OPENROUTER_API_KEY` |
| AC-30 | T5 | checkout `ref` = base sha, `persist-credentials: false`; notice step before secret check (G4) |
| AC-31 | T5 | regex: no `${{` inside any `run:` |
| AC-32 | T5 | every `uses` = `owner/repo@<40hex> # vX.Y.Z`, only the 3 actions; `gh api` check (V1) |
| AC-33 | T5 | timeout 10, concurrency group, job name, `DEVDIGEST_POST_AS`, metadata env, upload paths + `include-hidden-files` + `if-no-files-found: ignore` |
| AC-34 | T15, T12, T10 | route test: body ignored; route list has no upload/push route |
| AC-35 | T12, T9, T4, T3, M1 | 2 known + 1 new → 1 insert; concurrent refresh → still 1 row (unique) |
| AC-36 | T8, T12, T2 | table test — each mismatch → its reason, nothing written |
| AC-37 | T8, T12, T9, T3, M1 | it-test on stored row (source ci, pr_id null, verdict via gate, CI fields) |
| AC-38 | T12, T8 | mock runs per conclusion: failure/timed_out → failed row; success/skipped/cancelled → ignored |
| AC-39 | T8, T9 | it-test on `run_traces` (`config.source='ci'`, `ci` block, `manifest: missing` case) |
| AC-40 | T8, T12, T4 | oversize zip / entry → `artifact_too_large`, no row |
| AC-41 | T12 | one installation failing → others ingested, `degraded: true`, message |
| AC-42 | T12, T9 | after ingest status `active` |
| AC-43 | T13, T15, T9, T6, P1 | CI Runs component test per verdict; columns; link attrs; nav item after rebase |
| AC-44 | T13, T10, T6 | fake timers: refresh on open + every 60 s, none while `document.hidden`; button busy text; degraded banner; rejected count |
| AC-45 | T13, T6 | empty state texts + link to `/agents` |
| AC-46 | T2 | one `AgentManifest = z.object`; agent-runner typecheck/test/build green |
| AC-47 | T11, T12, T5, T7, T8 | fake secrets in mock SecretsProvider never appear in files/zip/trace/logs; V3 grep |

## Risks & mitigations
- Contract edit breaks the runner bundle → T2 acceptance runs `agent-runner` typecheck/test/build; additive-optional only.
- `runs.ts` / journal conflicts with A → expected; P2/P3 post-rebase procedure.
- Security regressions in the workflow → T5 is a literal template + validator; V3 security review; Workflow security table verified separately.
- GitHub quirks (G1 APPROVE, G7 tree size, G8 scopes, G9 404) → mitigations above; demo with `pr_comment` if the repo setting can't be enabled.
- Parallel implementers on one branch → strictly disjoint owned paths per wave (checked below); `run-plan` waits for each wave.
- Sonnet implementers drifting into tests or do-not-touch files → each task lists owned paths; main session checks `git diff --name-only` per wave against the owned list.

## Red-flags check
- [x] Every requirement maps to a task (AC-1 … AC-47 in the traceability table; nav item → P1)
- [x] Every task header cites AC-IDs; the AC → task → test table covers every AC
- [x] No specification was authored or edited — requirements were taken as input
- [x] Execution mode is recorded (multi-agent, ≤ 5 per wave: W0 1, W1 5, W2 4, W3 4, W4 2) and the plan is shaped for it
- [x] Dependencies form a DAG (see diagram; every Depends-on points to an earlier wave or M1)
- [x] (multi-agent) Concurrent tasks have non-overlapping Owned paths (W1: contracts / schema / adapters / ci workflow files / messages; W2: ci pure files / ingest-validate / repository+mappers / client hooks; W3: errors+export-service / ingest-service / app/ci / CiTab/ExportWizard; W4: routes+modules index / CiTab rest + hook-up)
- [x] Every Acceptance is measurable (commands, greps, HTTP codes, page checks)
- [x] Edits to existing shared contracts are explicitly called out (T2: additive; G12 trigger default; `adapters.ts` additive only)
