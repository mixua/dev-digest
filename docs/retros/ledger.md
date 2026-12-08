# Workflow Retro Ledger

One row per `/workflow-retro` run, so multi-agent runs can be compared over time.
Tokens from `analyze_journals.py` (deep mode, subagent journals). Claude agents run on the Claude Code subscription → `cost` lists only metered OpenRouter spend.

| date | label | agents | in→out tok | cache hit | wall | parallelism | cost | top recommendation |
|------|-------|--------|-----------|-----------|------|-------------|------|--------------------|
| 2026-12-06 | hw05-pr-brief (spec → plan → run-plan → fix iteration → P3) | 19 (all depth-1) | 0.7k→384k (22.3M cache-read) | 90% | ~2h20m | 1.3× | $0.125 (OpenRouter: Gemini review + briefs) | Decide lab-feature scope (Project Context) in Phase 0 and restart the session after porting new agents — the registry loads at session start, so spec-creator/planner ran as general-purpose |
