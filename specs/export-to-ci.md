# Spec: Export to CI (run a DevDigest agent in GitHub Actions)   |   Spec ID: SPEC-2026-12-18-export-to-ci   |   Status: approved
Supersedes: none

> File path is fixed by the HW07 brief (`specs/export-to-ci.md`) instead of the usual `YYYY-MM-DD-<slug>.md`.
> Sources: HW07 brief §0, §1, §3, §4, §6, §7, §12; HW07 shared decisions (fixed before the worktrees start); Lab 07 design (16 Agent → CI tab, 33 + wiz-step2/3/4 Export Wizard N12, 34 CI Runs N13, 42 CI Runs empty).
> Simplicity is a requirement: "a simple implementation, we iterate later". Reuse ready infra; never rewrite the core (run-executor, SSE, run_traces, RunTraceDrawer, reviewer-core, agent-runner).

## Problem & why
A DevDigest agent today reviews a PR only when the user clicks **Run Review** in the local studio. Teams want the same agent to run on every PR automatically and to block a merge on a CRITICAL finding, without the studio being online.

The pieces exist but are not wired: the `agent-runner` CLI (arrives via PR `chore/agent-runner`) runs the reviewer-core pipeline inside GitHub Actions from a checked-in manifest; tables `ci_installations` / `ci_runs`, `agent_runs.source = 'ci'`, the `eval-ci.ts` contracts (incl. `AgentManifest`, `CiResultArtifact`) and the UI scaffolds (`ExportWizardSteps`, `client/messages/en/ci.json`) are stubs nobody uses.

**User:** the owner of a review agent (Skills Lab → Agents) who maintains a GitHub repository.
**Why now:** HW07 deliverable; the runner and contracts already exist, so the work is export, workflow generation, ingest and two screens.

## Goals / Non-goals
- Goal: from the agent's **CI** tab, **Add to CI** opens a 4-step wizard **Target → Preview → Configure → Install**.
- Goal: Install opens a PR in the target repo from branch `devdigest/ci` with one atomic commit holding the manifest, skills, empty memory log, bundled runner and an (editable) workflow. Nothing is ever written to the default branch. Degraded path: download the same files as a zip.
- Goal: the generated workflow is self-contained (runs the bundled runner, no marketplace action) and meets every rule in *Workflow security*.
- Goal: CI results come back into the studio only through an authenticated pull (**Refresh**), are validated, and are stored as `agent_runs` with `source = 'ci'` plus a trace with CI provenance.
- Goal: a global **CI Runs** page (N13) and a CI tab with installations, CI run history and a **Fail CI on** selector.
- Non-goal: CircleCI / Jenkins / Generic CLI generators (shown disabled, "coming soon").
- Non-goal: a push/webhook ingest endpoint, a GitHub App, setting repo secrets or branch protection via API (the user does that in GitHub).
- Non-goal: individual CI findings in the studio (the runner's artifact carries only counts); no Accept/Dismiss on CI findings, no RunTraceDrawer prompt view for CI runs.
- Non-goal: CI Runs filters (date/agent/repo/status/source) from the design; the list is newest-first, capped.
- Non-goal: memory export (`.devdigest/memory.jsonl` is always empty), Persistent Memory, Learn, Curator (brief §12).
- Non-goal: uninstall / disable an installation from the studio.

## Out of scope
- `agent-runner/**` — fixed dependency, merged first in its own PR; B never edits it (behaviour changes go to a separate PR).
- Multi-Agent Review (A): multi-agent service/routes, `client/src/app/multi-agent-review/**`, the PR page and its picker; attribution fields are A's — B only reads them.
- reviewer-core, run-executor, SSE, `run_traces` shape for local runs, RunTraceDrawer, LiveLogStream — reused unchanged.
- This repo's own `.github/workflows/*.yml` (incl. HW06 `evals.yml`) — the generated workflow lives in the **target** repo only, so names/triggers/secrets cannot collide.
- Cleaning foreign files in the target repo (e.g. the legacy `.github/workflows/devdigest.yml` and old `.devdigest/agents/*.yaml` in `mixua/quick-blog`) — the export never deletes; the user removes them in the export PR (see *Demo check B*, D-4).
- The `ci_runs` table stays an unused stub (D-3).

## Inputs and provenance
| Input | Provenance | If absent |
|---|---|---|
| Agent config: name, version, provider, model, system prompt, strategy, `ci_fail_on`, ordered enabled linked skills (name + body) | `[deterministic: agent row + linked skills]` | Provider ≠ `openrouter` → export refused `ci_provider_unsupported` (AC-9) |
| Target repo (`owner/name`) chosen from the workspace's connected repos | `[deterministic: repos table]` | No connected repo → Target step shows "Connect a repository first" and Continue is disabled (AC-3) |
| Repo metadata: numeric repository id, default branch | `[deterministic: GitHub REST, user's GITHUB_TOKEN]` | Token missing → `github_not_configured`; repo not visible → `repo_not_found` (AC-20) |
| Bundled runner files (`agent-runner/dist/**`, built by `cd agent-runner && pnpm build`) | `[deterministic: local build output]` | Missing → export refused `runner_bundle_missing` with the build command (AC-21) |
| Workflow runs of the installed workflow + their `devdigest-result` artifact (`devdigest-result.json`, `devdigest-run.json`, `.devdigest/agents/*.yaml`) | `[deterministic: GitHub Actions REST, user's GITHUB_TOKEN]` | GitHub unreachable → refresh `degraded`, nothing written for that installation (AC-41); artifact missing/expired → per AC-38 |
| Review itself (findings, cost) | `[new: 1 LLM call chain per manifest per PR event — inside the target repo's CI, billed to its `OPENROUTER_API_KEY`]` | Secret absent → job fails with a clear message (AC-29) |

The studio makes **0 LLM calls** in this feature. Model input budget is the runner's (reviewer-core defaults) and is not changed here.

## User stories
- US-1: As an agent owner, I want an **Add to CI** wizard on the agent's CI tab, so I can install the agent into a repo without writing YAML.
- US-2: As an agent owner, I want to preview every file (and edit the workflow) before anything is written, so I know exactly what lands in my repo.
- US-3: As an agent owner, I want to choose triggers, how results are posted and the fail threshold, so the CI behaviour matches my team's process.
- US-4: As an agent owner, I want the files delivered as a PR from `devdigest/ci` (or as a zip), so a human reviews them before they take effect and `main` is never written directly.
- US-5: As a repo maintainer, I want the generated workflow to be safe by default (minimal permissions, no secrets for forks, no shell injection, pinned actions, base-branch config), so installing a reviewer does not open a supply-chain hole.
- US-6: As an agent owner, I want CI results pulled back into the studio and validated, so CI runs appear next to local runs with trustworthy repo / PR / commit / cost data.
- US-7: As an agent owner, I want a CI Runs page and a per-agent CI tab (installations, history, Fail CI on), so I can see where the agent runs and how it performs in CI.

## Acceptance criteria (EARS)

### CI tab (US-1, US-7)
- AC-1: The agent editor shall have a **CI** tab (after Evals) reachable via `?tab=ci`, showing: a "CI deployment" header with "Active in N repos" (N = installations with status `active`), **Update CI config** (enabled only when ≥ 1 installation exists), **Add to CI**, the **Fail CI on** selector, one row per installation, an "Add repository" tile, and the agent's CI run history.   _(observable: component test on a fixture with 0 and 2 installations; URL `?tab=ci` opens the tab)_
- AC-2: WHEN an installation row is shown, it shall display: repo `owner/name`, target "GitHub Actions", status (`pr_open` "PR open" with a link to the PR, `manual` "Manual install", `active` "Active"), short workflow version (first 7 chars), "Out of date" when the agent's current manifest differs from the exported one (AC-15), and the latest CI run's verdict with relative time (or "No runs yet").   _(observable: component test per status; out-of-date fixture)_
- AC-3: WHEN the user clicks **Add to CI** or "Add repository", the system shall open the Export Wizard at step 1 with the repo selector defaulting to the active repo. WHEN the user clicks **Update CI config** or an installation's update action, it shall open the wizard prefilled with that installation's repo, triggers and post-as. IF the workspace has no connected repo, THEN Continue shall be disabled with the text "Connect a repository first".   _(observable: component tests for the three entry points and the empty case)_
- AC-4: WHEN the user changes **Fail CI on** (Critical / Warning + / Any / Never, mapped to `critical` / `warning` / `any` / `never`), the system shall save it as the agent's `ci_fail_on` and show the help text "Exit non-zero when a finding at or above this severity lands. Pair with a required status check to block merges. Takes effect in CI after Update CI config."   _(observable: PATCH /agents/:id with `ci_fail_on`; reload keeps the value)_
- AC-5: WHEN the CI tab opens, the system shall list the agent's CI runs (newest first, max 20) with the CI Runs columns (AC-43) minus Agent, and shall trigger one ingest refresh (AC-34).   _(observable: component test; one refresh request per mount)_

### Export Wizard (US-1 … US-4)
- AC-6: The wizard shall render a modal titled "Export to CI" / "Run <agent> automatically on pull requests" with `ExportWizardSteps` labels Target, Preview, Configure, Install; Back returns to the previous step without losing state; closing the modal persists nothing.   _(observable: component test; no request issued on close)_
- AC-7: WHILE on **Target**, the system shall show GitHub Actions (selected, "recommended", "Runs on pull_request events") and CircleCI, Jenkins, Generic CLI as disabled cards labelled "coming soon", plus the target repo selector.   _(observable: disabled cards are not selectable and have `aria-disabled`)_
- AC-8: WHEN the user continues from Target, the system shall request a preview of the file set for (agent, repo, current configure options) and persist nothing.   _(observable: preview endpoint is read-only — no installation row, no GitHub write)_
- AC-9: IF the agent's provider is not `openrouter`, THEN preview and export shall be refused with 422 `ci_provider_unsupported` and the wizard shall say "The CI runner uses OpenRouter. Switch this agent to an OpenRouter model to export it."   _(observable: 422 + code; message rendered)_
- AC-10: WHILE on **Preview**, the system shall list "Files to create" and show the selected file's contents: `.devdigest/agents/<slug>.yaml`, one `.devdigest/skills/<skill-slug>.md` per enabled linked skill (in link order), `.devdigest/memory.jsonl` (empty), every file of the bundled runner under `.devdigest/runner/` (collapsed under one "bundled runner" entry with file count and total size), and `.github/workflows/devdigest-review.yml`.   _(observable: component test on a 2-skill agent lists 5 entries + runner group)_
- AC-11: WHILE on Preview, only the workflow file shall be editable ("editable" badge, text editor); the manifest, skills, memory and runner shall be read-only. A **Reset to generated** action shall restore the generated workflow.   _(observable: component test — edit, reset)_
- AC-12: WHILE on **Configure**, the system shall show trigger chips `pull_request:opened` and `pull_request:synchronize` (on by default) and `pull_request:reopened` (off by default); "Post results as" radios GitHub review ("recommended — the only option that sets a verdict"), PR comment, None (exit code only); a **Fail CI on** selector prefilled from the agent; and the hint "To block merges: set Fail CI on so the run exits non-zero, then add a required status check (DevDigest Review) in the repo's branch protection / ruleset. No GitHub App needed."   _(observable: component test for defaults and hint text)_
- AC-13: WHEN a Configure option changes and the workflow was not edited, the system shall regenerate the workflow (triggers, post-as) and the manifest (`ci_fail_on`) shown in Preview. WHILE the workflow has manual edits, the trigger and post-as controls shall be disabled with "Workflow edited manually — reset it in Preview to change these."   _(observable: component test both branches)_
- AC-14: IF every trigger chip is deselected, THEN Continue shall be disabled with "Select at least one trigger".   _(observable: component test)_
- AC-15: The manifest shall be serialized from the agent config (name, `version` = agent version, provider, model, system prompt, strategy, skill slugs, `ci_fail_on`) and shall parse back through the shared `AgentManifest` schema to an equal object. The installation shall store the manifest's content hash; an installation is "Out of date" when the hash of the agent's current manifest differs.   _(observable: round-trip unit test serialize → YAML parse → `AgentManifest.parse` deep-equals input; hash comparison test)_
- AC-16: Slugs shall be lowercase kebab-case derived from names, ASCII `[a-z0-9-]` only, ≤ 60 chars, and unique within one export (`-2`, `-3` suffix on collision); a name with no usable characters shall get `agent` / `skill`.   _(observable: table test incl. `../x`, emoji-only, duplicates)_
- AC-17: WHILE on **Install**, the system shall offer "Open a PR with these files" (recommended; text "DevDigest opens a PR in <repo> titled "Add DevDigest CI review: <agent>" with the N generated files") and "Copy files as a zip" ("add them manually"), plus a static note "If this repo already has another DevDigest workflow (e.g. `.github/workflows/devdigest.yml`) or old `.devdigest/agents/*.yaml`, delete them in the PR to avoid duplicate reviews."   _(observable: component test; N equals the file count incl. runner files)_
- AC-18: WHEN the user installs with "Open a PR", the system shall write all files as **one** commit on branch `devdigest/ci` (created from the repo's default branch if missing, otherwise on top of its tip), open a PR `devdigest/ci → <default branch>` (or reuse the open one), and upsert the installation (agent, repo) with status `pr_open`, PR URL, repository id, workflow version (hash of the final workflow text), manifest hash, manifest name, triggers, post-as and exported `ci_fail_on`. It shall never write to any other branch.   _(observable: GitHub mock — exactly one commit call with branch `devdigest/ci`; no call targets the default branch; installation row fields)_
- AC-19: The PR body shall contain: what was installed (agent, files), "Add the `OPENROUTER_API_KEY` secret (Settings → Secrets and variables → Actions)", "Make the `DevDigest Review` check required to block merges", the legacy-files note from AC-17, and "Reviews run with the base branch's `.devdigest/` — this PR is not reviewed by the agent it installs."   _(observable: snapshot of the PR payload)_
- AC-20: IF the GitHub token is missing, lacks the `workflow` scope (GitHub rejects writes under `.github/workflows/`), or the repo is not visible, THEN the export shall fail with 422 `github_not_configured` / `github_workflow_scope_missing` / 404 `repo_not_found`, the wizard shall show the fix ("Settings → API Keys: use a token with repo + workflow scope"), and no installation row shall be written.   _(observable: mock errors → codes; no row)_
- AC-21: IF the runner bundle (`agent-runner/dist/index.js`) is missing, THEN preview and export shall fail with 503 `runner_bundle_missing` and the message "Run `cd agent-runner && pnpm build` first." No partial file set shall be returned.   _(observable: test with the bundle path absent)_
- AC-22: IF the commit succeeds but opening the PR fails, THEN no installation row shall be written and a retry shall reuse the branch and open the PR (idempotent).   _(observable: mock — PR call throws, then retry → one PR, one row)_
- AC-23: WHEN the user installs with "Copy files as a zip", the browser shall download `devdigest-ci-<agent-slug>.zip` containing every file at its repo-relative path, make no GitHub write, and upsert the installation with status `manual`.   _(observable: unzip test lists all paths; GitHub mock call count 0)_
- AC-24: WHEN the final workflow (generated or edited) is exported, the system shall validate it and refuse with 422 `workflow_insecure` (listing each violation) IF it does not parse as YAML, OR has any trigger other than `pull_request` with types ⊆ {opened, synchronize, reopened}, OR its top-level `permissions` is not exactly `contents: read` + `pull-requests: write`, OR any `uses:` is not pinned to a 40-hex commit SHA, OR it references a secret other than `OPENROUTER_API_KEY` / `GITHUB_TOKEN`.   _(observable: table test — `pull_request_target`, `issue_comment`, `@v4`, `permissions: write-all`, `secrets.FOO` each rejected; the generated workflow passes)_
- AC-25: WHEN an install succeeds, the wizard shall show a success state with the PR link (or "zip downloaded"), the next steps (add secret, merge, make the check required), and the CI tab shall show the installation without a page reload.   _(observable: component test; query invalidation)_

### Generated workflow and its security (US-5) — see *Workflow security*
- AC-26: The generated workflow shall trigger only on `pull_request` with the selected types, never `pull_request_target`, `issue_comment`, `pull_request_review_comment` or `workflow_run`.   _(observable: generator unit test over all trigger subsets)_
- AC-27: The generated workflow shall declare top-level `permissions: { contents: read, pull-requests: write }` and no other permission.   _(observable: parsed-YAML unit test)_
- AC-28: The review job shall run only WHEN `github.event.pull_request.head.repo.full_name == github.repository` (same-repo PR), so fork PRs get no secret, no write token and no run.   _(observable: unit test on the job `if`; demo: fork PR shows the job "skipped")_
- AC-29: The job shall read `OPENROUTER_API_KEY` only from `secrets.OPENROUTER_API_KEY`, and IF it is empty, THEN a preflight step shall print `::error::OPENROUTER_API_KEY is not set. Add it in Settings → Secrets and variables → Actions.` and exit 1 before the runner starts.   _(observable: unit test on the step; demo run without the secret shows the message)_
- AC-30: The job shall never check out or execute PR-head code: it shall check out only the PR's **base** commit (`persist-credentials: false`), so `.devdigest/` (runner, manifests, skills) comes from the base branch; IF the base has no `.devdigest/runner/index.js`, THEN the job shall emit a `::notice::` "DevDigest is not on the base branch yet — merge the setup PR first" and succeed without reviewing.   _(observable: unit test on checkout ref; demo: the export PR itself is skipped with the notice)_
- AC-31: No `run:` script shall contain a `${{ … }}` expression; every GitHub context value used by a script (base SHA, PR number, repository, run id, head SHA) shall be passed via `env:` and referenced as a double-quoted shell variable.   _(observable: unit test — regex finds no `${{` inside any `run:` block)_
- AC-32: Every `uses:` shall be pinned to a full 40-hex commit SHA with a trailing `# vX.Y.Z` comment, for `actions/checkout`, `actions/setup-node` (Node 22) and `actions/upload-artifact` only; each SHA shall resolve to that release tag on GitHub.   _(observable: unit test for the pattern; plan-time check with `gh api repos/<action>/git/ref/tags/<tag>`)_
- AC-33: The job shall set `timeout-minutes: 10` and the workflow shall set `concurrency: { group: devdigest-review-<PR number>, cancel-in-progress: true }`; the job's `name` shall be `DevDigest Review` (the required-check name). The job shall run `node .devdigest/runner/index.js` with `DEVDIGEST_POST_AS` from Configure, then (with `if: always()`) write `devdigest-run.json` (commit SHA, repository id, PR number, run id — from env) and upload artifact `devdigest-result` with `devdigest-result.json`, `devdigest-run.json` and `.devdigest/agents/*.yaml` (`include-hidden-files: true`, `if-no-files-found: ignore`).   _(observable: generator unit test; demo artifact contents)_

### Ingest (US-6)
- AC-34: The system shall ingest CI results only via an authenticated studio request `POST /ci/refresh` (workspace request context) that takes **no result payload**; the server pulls results from the GitHub Actions API with the user's `GITHUB_TOKEN`. There shall be no endpoint that accepts a result file or result fields from the network.   _(observable: route test — body is ignored/rejected; route list has no upload/push route)_
- AC-35: WHEN a refresh runs, for each installation the system shall list completed runs of `.github/workflows/devdigest-review.yml` in the installation's repo (newest 30, created after the installation's first export) and skip runs already ingested (key: installation + run id + run attempt).   _(observable: mock with 2 known + 1 new run → 1 insert; concurrent refreshes → still 1 row, enforced by a unique constraint)_
- AC-36: WHEN a run's artifact is downloaded, the system shall accept it only IF: the run's repository id equals the installation's stored repository id; the run's event is `pull_request`; `devdigest-run.json` parses as `CiRunMetadata` and its `commit_sha` equals the run's `head_sha` (40-hex), its `repository_id` equals the stored id, its `run_id` equals the run id, and its `pr_number` is among the run's PRs (or the run lists none); `devdigest-result.json` parses as a non-empty `CiResultArtifact[]` (a bare object is accepted as a 1-element array) and contains an entry whose `agent` equals the installation's manifest name with `pr_number` equal to the metadata's. Otherwise it shall skip the run and count it in the refresh result as `rejected` with the reason.   _(observable: table test — each mismatch rejected with its reason; nothing written)_
- AC-37: WHEN a run is accepted, the system shall write one `agent_runs` row with `source = 'ci'`, the agent, `pr_id` null, status `done`, findings count, blockers and verdict computed by reviewer-core's deterministic gate from the artifact's severity counts and the installation's exported `ci_fail_on` (`blocked` if blockers > 0, else `passed`), cost, duration, model and provider from the run's manifest (AC-39), and the CI fields: installation, repo full name, PR number, commit SHA, Actions run id + attempt, run URL.   _(observable: integration test on the stored row)_
- AC-38: IF a completed run has no artifact (or it is expired) and its conclusion is `failure` or `timed_out`, THEN the system shall write an `agent_runs` row with `source = 'ci'`, status `failed`, verdict `failed`, error "No result artifact (job <conclusion>)" and the run's repo / PR / commit / URL from GitHub metadata. Runs with conclusion `success`, `skipped` or `cancelled` and no artifact shall be ignored.   _(observable: mock runs per conclusion)_
- AC-39: WHEN a run is written, the system shall store its trace with `config.source = 'ci'`, `config.agent`, `config.model`, `config.provider`, `config.version` = manifest version (`<manifest.version>` + short content hash of the manifest yaml found in the artifact), `config.pr`, and a `ci` provenance block (`CiRunProvenance`): commit SHA, repository id + full name, run id, attempt, run URL, runner version (artifact `version`), dependencies (skill slugs, workflow version), manifest hash. IF the artifact has no valid manifest for the agent, THEN model/provider shall be null and the trace shall say `manifest: missing`.   _(observable: integration test on `run_traces`)_
- AC-40: The artifact download shall be refused (run counted as `rejected: artifact_too_large`) IF the zip exceeds 1 MB or the JSON entry exceeds 256 KB uncompressed; the ingest shall never execute or render as HTML anything from the artifact.   _(observable: oversize fixture → rejected, no row)_
- AC-41: IF listing runs or downloading for an installation fails (network, 401/403, rate limit), THEN the refresh shall mark itself `degraded` with the message, write nothing for that installation and continue with the others. The response shall be `{ ingested, rejected: [{run_id, reason}], degraded, message }`.   _(observable: mock one installation failing → others ingested, `degraded: true`)_
- AC-42: WHEN at least one run of an installation is ingested, the installation status shall become `active`.   _(observable: integration test)_

### CI Runs page (US-7)
- AC-43: The sidebar GLOBAL group shall contain **CI Runs** (`/ci`); the page (title "CI Runs", subtitle "Agent reviews executed inside CI · not local runs") shall list `source = 'ci'` runs of the workspace, newest first, max 100, with columns: Time, Repository, PR (`#N` linking to the GitHub PR), Commit (7-char SHA), Agent, Verdict (Passed / Blocked / Failed), Findings (critical / warning / suggestion counts, "—" if none), Cost (`$0.00`, "—" if null), Duration (`7.4s`, "—" if null), Job (link "View in Actions" to the run URL, `target=_blank rel=noopener noreferrer`).   _(observable: component test on a fixture of each verdict)_
- AC-44: WHEN the CI Runs page opens, the system shall run one refresh; WHILE the page is visible, it shall refresh every 60 s ("auto-refresh on"); the **Refresh** button shall refresh immediately and show "Refreshing…" while busy; a `degraded` result shall show a non-blocking warning banner with the message, and `rejected` runs a count "N runs rejected" with reasons on hover.   _(observable: component test with fake timers; no refresh while `document.hidden`)_
- AC-45: IF there are no CI runs, THEN the page shall show "No CI runs yet" / "Once you export an agent to CI, every automated review shows up here." and a "Set up CI for an agent" button linking to the Agents page.   _(observable: component test)_

### Shared contract (US-5, US-6)
- AC-46: The manifest shall be validated by **one** Zod schema, `AgentManifest` in the server copy of `vendor/shared/contracts/eval-ci.ts`, which the runner already imports through its `@devdigest/shared` path alias; the studio shall not define a second manifest schema. Changes to `AgentManifest` / `CiResultArtifact` shall be additive and optional only.   _(observable: grep finds one `AgentManifest = z.object`; `cd agent-runner && pnpm typecheck && pnpm test && pnpm build` green after B's changes)_
- AC-47: The exported file set, `devdigest-run.json`, the stored trace and every studio log line produced by this feature shall contain no secret value (OpenRouter key, GitHub token, any configured API key).   _(observable: test exports with known fake secret values set and asserts none appears in any file/trace/log; demo step 7)_

## Workflow security (mandatory; verified separately)
| Rule | Covered by |
|---|---|
| `permissions:` exactly `contents: read`, `pull-requests: write` | AC-27, AC-24 |
| `pull_request`, never `pull_request_target` / comment triggers | AC-26, AC-24 |
| `OPENROUTER_API_KEY` only from Actions secrets; clear failure when absent | AC-29 |
| Fork PRs: no secrets, no write token, no fork code with secrets | AC-28, AC-30 |
| Untrusted PR data (title, body, branch names, diff, comments) never interpolated into shell — `env` + quotes | AC-31 |
| `actions/*` pinned to full commit SHA | AC-32, AC-24 |
| Result artifact without secrets | AC-47; runner writes counts only |
| `timeout-minutes` + `concurrency` cancel-in-progress per PR | AC-33 |
| PR cannot swap its reviewer: config/runner from the base commit | AC-30 |
| User edits cannot reintroduce the above holes | AC-24 |

Accepted residual risk: on `pull_request`, GitHub reads the workflow file from the PR's merge ref, so a **same-repo** contributor (who already has write access) could edit the workflow in their PR. This is inherent to `pull_request`; mitigated by fork gating, base-commit checkout, and the human review of the PR. Not handled further.

## Edge cases
- Agent has no enabled linked skills → manifest `skills: []`, no skill files → AC-10, AC-15.
- Agent / skill names collide or contain path characters → AC-16.
- Agent provider is OpenAI/Anthropic → AC-9.
- Runner not built in this tree → AC-21.
- Token lacks `workflow` scope → AC-20.
- `devdigest/ci` already exists (previous export, merged or not) → commit on its tip, reuse open PR or open a new one → AC-18, AC-22.
- Same agent exported twice to the same repo → installation upserted, not duplicated → AC-18.
- Two agents exported to the same repo → both manifests in `.devdigest/agents/`, one shared workflow (last export's triggers/post-as win); the runner reviews with all; ingest picks each agent's entry by manifest name → AC-36. accepted: shared workflow settings.
- Legacy foreign DevDigest files in the target repo (quick-blog `devdigest.yml`, old manifests) → not touched; user deletes them in the export PR → AC-17, AC-19.
- User edits the workflow into an insecure shape → AC-24.
- User changes Fail CI on after export → CI keeps the exported value until Update CI config; tab shows "Out of date" → AC-2, AC-4, AC-15.
- Export PR itself triggers the workflow before merge → base has no runner → notice, success, nothing ingested → AC-30, AC-38.
- Secret not added yet → job red with clear message; ingest records `failed` → AC-29, AC-38. After adding the secret, a re-run (new attempt) is ingested separately → AC-35.
- Fork PR → job skipped, nothing ingested → AC-28, AC-38.
- Gate triggers (exit 1) → artifact still uploaded (`if: always()`), verdict `blocked` → AC-33, AC-37.
- Runner hard-fails (invalid manifest, LLM error) → no artifact, conclusion `failure` → `failed` row → AC-38.
- Artifact forged/mismatched (wrong repo id, SHA, run id, PR, agent) → rejected → AC-36.
- Artifact oversized / zip bomb → AC-40.
- Artifact expired (retention) → treated as missing → AC-38.
- Repo renamed or transferred → matched by repository id; a different repo under the old name is rejected → AC-36.
- GitHub rate limit / outage during refresh → AC-41.
- Two refreshes at once (page + tab) → unique key → AC-35.
- Push cancels an in-flight run (concurrency) → conclusion `cancelled`, ignored → AC-38.
- Agent deleted → its installations cascade; its CI `agent_runs` keep `agent_id = null` (existing FK) and still list on CI Runs with Agent "—" → accepted: no handling beyond the FK.
- Installation's repo disconnected from the workspace → installation kept; refresh still uses its stored `owner/name` → accepted.
- More than 30 new runs between refreshes → older ones not ingested → accepted (ceiling; page through later).
- Runner bundle has extra chunk files (ncc split, e.g. `300.index.js`) → all files under `dist/` are exported → AC-10.
- `upload-artifact` skips hidden paths by default → `include-hidden-files: true` → AC-33.

## Non-functional
- Preview response ≤ 2 s p95 locally (bundle read from disk; no GitHub call except repo metadata).
- Export: exactly 1 commit + ≤ 1 PR creation per install; ≤ 10 GitHub API calls besides blob uploads.
- Refresh: ≤ 1 list call per installation + ≤ 1 download per new run; auto-refresh at most once per 60 s per open page (stays far below GitHub's 5,000 req/h).
- Security: *Workflow security* table; artifact limits AC-40; no secret in any output AC-47; zero LLM calls in the studio.
- a11y: WCAG 2.1 AA for the wizard and tables — keyboard-operable steps, radios and chips, focus trapped in the modal and returned to the trigger on close, disabled cards with `aria-disabled` + text, verdict not conveyed by colour alone.

## Cross-module interactions
- **client ↔ server (ci module):** preview, export, installations, CI runs, refresh (contracts below).
- **server ↔ GitHub:** through the existing `GitHubClient` port only (`commitFiles`, `findOpenPr`, `openPullRequest`) plus additive port methods for repository metadata, workflow runs and artifact download (B adds them with a mock).
- **server ↔ agent-runner:** build-time only — the server reads `agent-runner/dist/**` as files to export and shares `AgentManifest` / `CiResultArtifact` through `server/src/vendor/shared` (runner imports via alias). No runtime call.
- **server ↔ reviewer-core:** only the pure gate helpers (`countBlockers` / `gateTriggered`) at ingest.
- **server ↔ agents module:** read agent + linked skills via the container; `ci_fail_on` saved through the existing agent PATCH.
- **target repo CI ↔ studio:** no direct connection; results travel as an Actions artifact that the studio pulls.

```mermaid
sequenceDiagram
  participant U as User
  participant W as Studio web
  participant S as Studio API (ci)
  participant G as GitHub API
  participant A as Actions (target repo)
  U->>W: Add to CI → Target/Preview/Configure
  W->>S: preview(agent, repo, options)
  S-->>W: files (manifest, skills, memory, runner, workflow)
  U->>W: Install → Open a PR
  W->>S: export(agent, repo, options, workflow text)
  S->>S: validate workflow (AC-24)
  S->>G: one commit on devdigest/ci + open/reuse PR
  S-->>W: installation (pr_open) + PR URL
  Note over U,G: user reviews PR, adds OPENROUTER_API_KEY, merges, makes check required
  A->>A: pull_request → base checkout → runner → review/comment → exit code
  A->>G: upload artifact devdigest-result
  W->>S: POST /ci/refresh
  S->>G: list runs + download artifact (user token)
  S->>S: validate repo id / SHA / run / PR / agent / schema
  S-->>W: {ingested, rejected, degraded}
```

Failure contract: export is all-or-nothing on the studio side (no row unless commit + PR succeed); refresh is per-installation best-effort (`degraded`), per-run all-or-nothing (accepted or rejected, never partial rows).

## Contracts
Shapes only; all additive, in `vendor/shared/contracts/eval-ci.ts` (both copies identical for API shapes; `AgentManifest` lives in the server copy only, because only server + runner parse manifests).
- `AgentManifest` (existing) + optional `version: int` (agent version at export).
- `CiExportInput` (existing, extended): `repo`, `target: 'gha'`, `action: 'open_pr' | 'files'`, `post_as`, `triggers ⊆ {opened, synchronize, reopened}` (default `[opened, synchronize]` — changes the current default that includes `reopened`), `ci_fail_on`, `workflow_override?: string`. Preview takes the same minus `action`.
- `CiPreview` (new): `{ files: CiFile[], runner: { files: int, bytes: int }, workflow_generated: string }`.
- `CiFile` (existing): `path`, `contents`, `editable`.
- `CiInstallation` (existing, extended): `id`, `agent_id`, `repo`, `target_type`, `installed_at`, + `status: 'pr_open'|'manual'|'active'`, `pr_url?`, `workflow_version`, `manifest_hash`, `out_of_date: bool`, `triggers`, `post_as`, `ci_fail_on`, `last_run?: { verdict, ran_at }`.
- `CiExport` (existing): `installation`, `files`, `pr_url` (null for zip).
- `CiRunMetadata` (new; `devdigest-run.json`): `commit_sha (40-hex)`, `repository_id: int`, `run_id: int`, `pr_number: int`.
- `CiResultArtifact` (existing, unchanged — produced by the runner).
- `CiRunProvenance` (new; trace `ci` block): `commit_sha`, `repository_id`, `repo`, `run_id`, `run_attempt`, `run_url`, `runner_version?`, `manifest_hash?`, `dependencies: { skills: string[], workflow_version }`.
- `CiRun` (existing, extended; list row): `id`, `ran_at`, `repo`, `pr_number`, `commit_sha`, `agent_id?`, `agent`, `verdict: 'passed'|'blocked'|'failed'`, `findings_count`, `critical`, `warning`, `suggestion`, `cost_usd`, `duration_ms`, `github_url`, `error?`.
- `CiRefreshResult` (new): `{ ingested: int, rejected: {run_id, reason}[], degraded: bool, message: string|null }`.
- Endpoints: `POST /agents/:id/ci/preview`, `POST /agents/:id/export-ci`, `GET /agents/:id/ci-installations`, `GET /agents/:id/ci-runs`, `GET /ci/runs`, `POST /ci/refresh`. Errors use the existing error envelope with the codes in the ACs.
- Persistence (shape): `ci_installations` gains status, pr URL, repository id, workflow version, manifest hash + name, triggers, post-as, exported fail-on, unique (agent, repo). `agent_runs` gains nullable CI columns: installation, repo, PR number, commit SHA, run id, run attempt, run URL, verdict, severity counts; unique (installation, run id, run attempt).
- Attribution: B reads A's attribution fields as defined in `specs/multi-agent-review.md` and never adds or changes them. CI rows have no multi-run link (null).

## Untrusted inputs
- PR title, body, branch names, diff and comments in the target repo: never interpolated into workflow shell (AC-31); the runner wraps diff/body with `wrapUntrusted()` and gates with `groundFindings()` (reviewer-core invariants, unchanged).
- The Actions artifact (`devdigest-result.json`, `devdigest-run.json`, manifests): attacker-influenceable by a same-repo contributor → schema-validated, cross-checked against GitHub metadata (AC-36), size-capped (AC-40), rendered as plain text only; numbers are displayed "as reported by CI".
- The user-edited workflow: validated before export (AC-24).
- `display_title` / names from GitHub are rendered as text (React escaping), links only to `https://github.com/` URLs taken from the API.

## Ownership (fixed by the HW07 shared decisions)
B (`feat/export-to-ci`, worktree `../devdigest-ci`) owns:
- server: `server/src/modules/ci/**` (manifest serialization, workflow generation + validation, export, ingest, routes); its registration in `server/src/modules/index.ts`; `server/src/db/schema/ci.ts`; the CI columns on `agent_runs` in `server/src/db/schema/runs.ts`; its migration (+ journal/snapshot).
- GitHub port additions: `server/src/vendor/shared/adapters.ts` (`GitHubClient` — additive methods only), the octokit adapter `server/src/adapters/github/**`, `server/src/adapters/mocks.ts` GitHub mock, container wiring if needed. ADDITIVE ONLY: new methods (repo metadata, list workflow runs, download artifact); no change to existing signatures. A does not touch these. _(Decided (user, 2026-12-18))_
- server dependency: add `yaml` to `server/package.json` (+ lockfile) as a separate first task, before any ci module work. _(Decided (user, 2026-12-18))_
- contracts: `vendor/shared/contracts/eval-ci.ts` (server + client copies).
- client: `client/src/app/ci/**`, `client/src/app/agents/[id]/**/CiTab/**`, plus the minimal hook-up of the tab in `client/src/app/agents/[id]/page.tsx` (`VALID_TABS`) and `client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts}`; `client/src/lib/hooks/ci*.ts`; `client/messages/en/ci.json` (extend the scaffold); the CI tab label in `client/messages/en/agents.json`. A never touches the agent editor files, `page.tsx` or `agents.json`. _(Decided (user, 2026-12-18))_
- B never touches: `agent-runner/**`, multi-agent service/routes/page, the PR page / picker, reviewer-core.

## Shared contracts and shared zones
| File | Owner / rule |
|---|---|
| `vendor/shared/contracts/eval-ci.ts` (both copies) | B only |
| `vendor/shared/contracts/multi-agent.ts` (both copies) + attribution fields | A only; B reads |
| `vendor/shared/index.ts` (both copies) | both may add an export line; B resolves on rebase |
| `server/src/db/schema/runs.ts` | A: multi-run column; B: CI columns; B resolves on rebase |
| `server/src/db/migrations/meta/_journal.json` + snapshots | regenerated (see Merge order) |
| `client/src/vendor/ui/nav.ts` | A owns and creates the GLOBAL group; B adds "CI Runs" (`/ci`) into it **after** A is merged |
| `server/src/modules/index.ts` | only B registers `ci` |
| `AgentManifest` / `CiResultArtifact` | one schema, server copy; consumed by agent-runner via alias; additive-optional changes only (AC-46) |

## Merge order
Three PRs, base `hw-base`, merged with **merge commits** (no squash), in order:
1. `chore/agent-runner` — the runner, verbatim from `lesson-7-lab/multiagents-finish`.
2. `feat/multi-agent-review` (A) — adds the GLOBAL nav group and the attribution contract.
3. `feat/export-to-ci` (B) — after A merges, B rebases on `hw-base` and:
   - drops its own local migration file + journal entry and regenerates with `pnpm db:generate` (becomes `0017`);
   - resolves the expected conflicts only (`runs.ts`, `vendor/shared/index.ts`, journal/snapshots);
   - adds the **CI Runs** nav item into A's GLOBAL group;
   - reads A's attribution contract only;
   - reruns every verification command.
Each PR contains only its own files: `git diff --name-only hw-base...feat/export-to-ci` lists only B-owned and shared files above.

## Environment isolation
- DB: database `devdigest_ci` in the shared Postgres container; migrations run there only; `DATABASE_URL` in the tree's `server/.env` (not committed).
- Ports: API 3201, web 3200 (A: 3101/3100; main: 3001/3000).
- `DEVDIGEST_CLONE_DIR` absolute and separate for this tree; `pnpm install` in this tree; secrets only in local `.env`.
- The runner bundle is built in this tree (`cd agent-runner && pnpm install && pnpm build`) before Preview/Export.
- GitHub token for the studio: classic PAT with `repo` + `workflow` scope (today it has only `repo`; the user adds `workflow` before demo B — see *Demo prerequisites*).

## Verification
- server: `pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm exec vitest run .it.test && pnpm verify:l06`
- client: `pnpm typecheck && pnpm test`, then open `/ci` and the agent CI tab in the running app (port 3200) and walk the wizard with Playwright.
- agent-runner (schema parity, AC-46): `cd agent-runner && pnpm typecheck && pnpm test && pnpm build`.
- harness: `cd evals && pnpm eval:quality`.
- Generated-workflow checks (AC-24, AC-26 … AC-33) are unit tests over the generator output; SHA pins are checked once with `gh api` at plan time.

## Demo prerequisites
- The studio `GITHUB_TOKEN` (classic PAT) has `repo` **and** `workflow` scope; the user adds `workflow` before demo B (without it the export fails with `github_workflow_scope_missing`, AC-20).
- Only OpenRouter agents are exportable (D-7). The demo exports a copy of **Security Reviewer** set to provider `openrouter`, model `deepseek/deepseek-v4-flash`.
- `agent-runner` is built in this tree (`cd agent-runner && pnpm build`).
- Action SHA pins (AC-32) are looked up with `gh api` at plan time.

## Demo check B (user performs the GitHub steps; agent prepares and verifies)
1. Export an agent to `mixua/quick-blog` → studio opens a PR from `devdigest/ci` with manifest, skills, memory, workflow, runner.
2. User reviews the PR manually (permissions, triggers, secrets, no PR-code execution), deletes the legacy `.github/workflows/devdigest.yml` and unwanted old `.devdigest/agents/*.yaml` in that PR, adds the `OPENROUTER_API_KEY` secret, merges.
3. User opens a test PR **in the same repo** (not a fork) with a deliberate CRITICAL flaw (e.g. a hardcoded fake key).
4. Actions runs the runner → reviewer-core + grounding gate → result posted as a review/comment.
5. With Fail CI on = CRITICAL the check is red; the user makes `DevDigest Review` a **required** check (ruleset/branch protection) so it blocks merge (a REQUEST_CHANGES verdict alone does not).
6. CI Runs shows the run via Refresh with the correct repo, PR, commit SHA, verdict and Actions link.
7. Agent checks the job log and the downloaded artifact contain no secret value.

## Decisions
All decisions below were approved with the spec: Decided (user, 2026-12-18).
- D-1 **Ingest auth = studio pulls** (`POST /ci/refresh`, user's `GITHUB_TOKEN`), not a push endpoint with a per-installation secret. Why: the studio is local-first on localhost — Actions runners cannot reach it without a tunnel; a push endpoint would need a public URL plus a secret in every target repo. Pulling needs no new secret, has nothing to forge on the studio side (no payload), and authenticity comes from GitHub's API (TLS, token-scoped) plus repository-id / SHA / run / PR cross-checks (AC-36).
- D-2 **One manifest schema = the existing `AgentManifest` in the server shared contract**, already imported by the runner via `@devdigest/shared` → server path alias. No duplicate schema; parity is proven by the studio round-trip test + the runner's typecheck/test/build.
- D-3 CI results are stored only in `agent_runs` (`source='ci'`) + `run_traces`; the `ci_runs` stub table is left unused; the `CiRun` contract is the list-row view over `agent_runs`.
- D-4 The workflow path is `devdigest-review.yml` (brief). The export never deletes or renames the legacy `devdigest.yml`; the user removes it in the export PR (static note in Install step + PR body).
- D-5 Job checks out the **base** commit only (stronger than "restore `.devdigest` from base"): the runner needs only `.devdigest/` and fetches the diff via the API.
- D-6 Only the workflow is editable in Preview; edits are validated, and while edited the workflow-affecting Configure controls are locked (AC-13).
- D-7 Export only for OpenRouter agents (the runner only has `OpenRouterProvider`).
- D-8 Verdict = deterministic gate on artifact counts with the installation's exported `ci_fail_on`; "Job" link = the Actions run URL (job-level URL needs an extra call).
- D-9 Target repo = chosen from the workspace's connected repos (default: active repo); base branch = the repo's default branch.
- D-10 Fail CI on shows four options (adds "Any", which exists in `CiFailOn`) instead of the design's three.
- D-11 Default triggers `opened, synchronize` (design + brief), `reopened` opt-in; job timeout 10 min.
- D-12 (supersedes the "editable" part of AC-11, AC-13 lock and D-6) The workflow is read-only in Preview; `workflow_override` is accepted only if identical to the generated workflow, otherwise 422 `workflow_insecure`. Why: security review found validator bypasses for edited workflows (expression parsing, step `shell:`/`with:` exfiltration); free edits cannot be made safe by validation. Decided (user, 2026-12-19).

## Open questions
None open. Resolved (Decided (user, 2026-12-18)):
- `yaml` may be added to `server/package.json` — as a separate first task.
- Additive-only GitHub client additions in `adapters.ts`, `adapters/github/**`, `adapters/mocks.ts` (+ container wiring) — B-owned (see *Ownership*).
- CI tab hook-up in `agents/[id]/page.tsx`, `AgentEditor.tsx`, `AgentEditor/constants.ts`, `messages/en/agents.json` — B-owned.
- No background refresh while the app is closed: refresh on page open, every 60 s while CI Runs is visible, and on Refresh (AC-44).
- Token `workflow` scope and OpenRouter-only demo agent — recorded in *Demo prerequisites*.
- Action SHAs are resolved at plan time (AC-32).
