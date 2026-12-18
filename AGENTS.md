# DevDigest — agent guide

> `AGENTS.md` is the source of truth; every `CLAUDE.md` is a symlink to its sibling `AGENTS.md` (for Claude Code). Edit `AGENTS.md`.

Local-first AI PR reviewer. Course starter: Part-0 works end to end; each lesson adds one feature.

## Stack
- Node ≥ 22 (`nvm use 22`), TypeScript ESM. Package managers: **pnpm** in `server/`, `client/`, `agent-runner/`; **npm** in `reviewer-core/`, `e2e/`.
- `server/` Fastify 5 + Drizzle ORM + Postgres/pgvector (Docker) · `client/` Next.js 15 + React 19 + TanStack Query + next-intl
- `reviewer-core/` pure review engine (zod, OpenAI-compatible SDK) · `agent-runner/` CI runner bundled (ncc) into exported repos, needs `server/` + `reviewer-core/` deps installed · `e2e/` deterministic browser flows (no LLM) · tests: vitest everywhere

## Commands
- Bootstrap from zero (Postgres → .env → deps → migrate → seed → API :3001 + web :3000): `./scripts/dev.sh` (`--db-only`, `--no-client`, `--no-seed`)
- Postgres only: `docker compose up -d` · stop: `docker compose down` (`-v` drops data)
- Verify before commit — per touched package (details in its AGENTS.md):
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`
  - `cd client && pnpm typecheck && pnpm test`
  - `cd reviewer-core && npm run typecheck && npm test`
  - `cd agent-runner && pnpm typecheck && pnpm test && pnpm build`
- UI changes: also open the page in the running app — tests/typecheck don't catch Next bundling errors (see `client/INSIGHTS.md`).
- Product eval gate (no LLM, fast): `cd server && pnpm verify:l06` — scoring table + 0-LLM, run snapshot, eval-contract parity, migrations it-test.
- Harness evals (`evals/`, pnpm; details in `evals/README.md`):
  - `cd evals && pnpm eval:quality` — static skill checks, no model, no tokens (also the blocking CI job)
  - `pnpm eval:skills` · `pnpm eval:agents` · `pnpm eval:workflow` — model-graded tiers (Claude subscription locally; OpenRouter in CI); narrow with `pnpm exec vitest run skills/<name>` / `agents/<name>`
  - noisy result → `pnpm eval:repeat` + `pnpm eval:delta` (baseline vs candidate), never conclude from one run

## Before answering
Always search the relevant package's `docs/`, `specs/`, and `INSIGHTS.md` for what the
user asks about FIRST — these are curated and may already answer it — then read code.

## Session protocol (engineering-insights loop)
- **Start:** before touching a package, read its `INSIGHTS.md` and summarize the top 3
  relevant points back — this forces an active read and catches a silently-failed load.
- **Before recording an insight:** re-read that package's `INSIGHTS.md` and do not duplicate
  what's already there.
- **End of session:** run `/engineering-insights`. Record only substantial, file-grounded,
  non-duplicate findings; if nothing substantial came up, write nothing — but don't skip the
  check. Writes are strictly append-only (never overwrite an `INSIGHTS.md`).

## Conventions (not obvious from code)
- NOT a monorepo workspace — each package has its own package.json/lockfile; cross-package code is shared via tsconfig path aliases.
- Modules are registered statically in `server/src/modules/index.ts` (no filesystem autoload).
- ESM: relative imports carry the `.js` extension.

## Do-not-touch
- `server/src/vendor/shared/` and `server/src/db/migrations/` — never hand-edit without coordination.

## Use when
- Stack, commands, architecture, how to run → read `README.md`
- Working inside a package → read that package's AGENTS.md: `server/AGENTS.md`, `client/AGENTS.md`, `reviewer-core/AGENTS.md`, `agent-runner/AGENTS.md`, `e2e/AGENTS.md`
- Agent prompt templates → read `docs/agent-prompts/`

## Read When / Run When (evals)
- Changed `.claude/skills/<name>/**` → run `cd evals && pnpm eval:quality`, then `pnpm exec vitest run skills/<name>` if `evals/skills/<name>/` exists (no evals → say so; don't claim it was checked).
- Changed `.claude/agents/<name>.md` → `pnpm exec vitest run agents/<name>` (if it has evals) + `pnpm eval:workflow` (dispatch may change).
- Changed `AGENTS.md` / `CLAUDE.md` / `.claude/settings.json` hooks → `pnpm eval:workflow` (system-level effect, invisible to skill evals).
- Changed a DevDigest review agent's system prompt / model / skills, or `server/src/modules/evals/**` → `cd server && pnpm verify:l06`, then a product eval run on the agent's gold set (Agents → Evals → Run all evals); compare with the previous run on the same `dataset_version` before merging.
- Model-graded evals cost tokens: state the suite, model and expected cost before running.
