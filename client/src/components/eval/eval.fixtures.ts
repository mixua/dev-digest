import type { EvalSuiteRun } from "@devdigest/shared";

/** Test fixture: a completed suite run. */
export function makeRun(over: Partial<EvalSuiteRun> & { id: string }): EvalSuiteRun {
  return {
    owner_kind: "agent",
    agent_id: "a1",
    agent_name: "Sec",
    skill_id: null,
    skill_name: null,
    scope: "all",
    status: "completed",
    status_reason: null,
    dataset_version: "ds1aaaaaaaa",
    agent_config: {
      agent_version: 7,
      prompt_version: "a1b2c3d4e5",
      system_prompt: "p",
      provider: "openai",
      model: "gpt-4.1",
      strategy: "single-pass",
      skills: [],
    },
    skill_config: null,
    arms: null,
    model: "gpt-4.1",
    metrics: { recall: 0.8, precision: 0.6, citation_accuracy: 1, invalid_citations: 0, unlabeled: 0 },
    passed: 3,
    total: 4,
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0.0123,
    duration_ms: 1000,
    started_at: "2026-01-01T00:00:00Z",
    finished_at: "2026-01-01T00:01:00Z",
    ...over,
  };
}
