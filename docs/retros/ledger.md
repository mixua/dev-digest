# Workflow Retro Ledger

One row per `/workflow-retro` run, so multi-agent runs can be compared over time.
Tokens from `analyze_journals.py` (deep mode, subagent journals). Claude agents run on the Claude Code subscription → `cost` lists only metered OpenRouter spend.

| date | label | agents | in→out tok | cache hit | wall | parallelism | cost | top recommendation |
|------|-------|--------|-----------|-----------|------|-------------|------|--------------------|
| 2026-12-06 | hw05-pr-brief (spec → plan → run-plan → fix iteration → P3) | 19 (all depth-1) | 0.7k→384k (22.3M cache-read) | 90% | ~2h20m | 1.3× | $0.125 (OpenRouter: Gemini review + briefs) | Decide lab-feature scope (Project Context) in Phase 0 and restart the session after porting new agents — the registry loads at session start, so spec-creator/planner ran as general-purpose |
| 2026-12-20 | hw07-fanout (main + A + B worktrees: specs → plan → run-plan → review → fix → rebase → GitHub demo → video) | 53 (main 15 + A 8 + B 30; all depth-1) | 2.2k→1.12M (79.0M cache-read) | 89% | 42h20m calendar to last merge (agent Σ ≈ 3.5h of work) | ≈0.1× (human checkpoints + subscription rate limit dominate) | $107.50 /cost (A 12.58 · B 31.77 · main 63.15) + $0.30 product LLM | Decide secure-by-default (generated-only workflow) and reserve migration numbers in the spec; preflight API keys before paid demos |
