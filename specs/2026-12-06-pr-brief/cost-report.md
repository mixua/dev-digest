# Cost report — PR Why + Risk Brief

## Build cost (SDD pipeline, 2026-12-06)

Subagent token totals as reported by the Claude Code harness per run (`subagent_tokens`, includes cached context). Claude models run on the Claude Code subscription, so there is no per-call dollar figure for them; OpenRouter calls have exact cost.

| Role | Model | Runs | Tokens |
|---|---|---|---|
| spec-creator (questions → spec → amend 1 → amend 2) | Claude Opus | 4 | 300,007 |
| implementation-planner (plan → amendments) | Claude Opus | 2 | 231,020 |
| implementer (T1, T2, T3, T4+T5, T6, T7, 2× fix iteration, T8, server cosmetics) | Claude Sonnet | 10 | 931,671 |
| architecture-reviewer | Claude Sonnet | 1 | 63,473 |
| plan-verifier (initial, final, amend-2 scoped) | Claude Sonnet | 3 | 118,802 + scoped run |
| pr-self-review (UI + backend buckets) | Claude Sonnet | 2 | 119,702 |
| **Subtotal (Claude)** | | **22** | **≈ 1.76 M** |
| Cross-model plan review | `google/gemini-4-neon` (OpenRouter) | 1 | 12,244 in / 5,795 out — **$0.124** |

OpenRouter spend for the whole day on this key: **$0.125** (Gemini review + all brief / intent generations during development).

Process cost drivers: Opus for spec/plan (the most context per run); implementers re-read the plan and module docs each run — 10 runs ≈ 53% of all tokens. Batching tasks per lane (T4+T5 in one run) and scoped re-verification kept the count down.

## Runtime cost (one brief)

From `pr_brief.meta` / the `brief: generated (1 LLM call)` log, model `openrouter / deepseek/deepseek-v4-flash`:

| Run | Input tokens | Output tokens | Cost |
|---|---|---|---|
| Demo PR #10, first version (no line ranges) | 991 | 2,494 | $0.00017 |
| Demo PR #10, final (with changed-line ranges) | 693 | 958 | **$0.000073** |

Budget is 8,000 input tokens; the demo PR uses ~9% of it. One LLM call per generation; reloads are served from the `pr_brief` cache at $0.
