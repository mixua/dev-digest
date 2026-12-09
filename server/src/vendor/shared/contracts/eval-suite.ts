import { z } from 'zod';
import { Finding, Severity, FindingCategory } from './findings.js';
import { EvalCase } from './knowledge.js';

/**
 * Eval pipeline (L06 HW) — API shapes for eval cases, suite runs and results.
 * Additive: template contracts (EvalRun, EvalCase, EvalRunRecord, ...) stay untouched.
 */

export const EvalExpectation = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalCaseStatus = z.enum(['draft', 'confirmed']);
export type EvalCaseStatus = z.infer<typeof EvalCaseStatus>;

export const EvalCaseOutcome = z.enum(['pass', 'fail', 'error', 'skipped']);
export type EvalCaseOutcome = z.infer<typeof EvalCaseOutcome>;

export const EvalRunStatus = z.enum(['running', 'completed', 'partial', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const EvalRunStatusReason = z.enum([
  'time_cap',
  'cost_cap',
  'case_cap',
  'all_errored',
  'interrupted',
]);
export type EvalRunStatusReason = z.infer<typeof EvalRunStatusReason>;

export const EvalFindingClassification = z.enum(['match', 'false_positive', 'unlabeled']);
export type EvalFindingClassification = z.infer<typeof EvalFindingClassification>;

/** PR metadata frozen with the case (input_meta). */
export const EvalPrMeta = z.object({
  repo_full_name: z.string(),
  pr_number: z.number().int(),
  title: z.string(),
  author: z.string(),
  description: z.string().nullable(),
});
export type EvalPrMeta = z.infer<typeof EvalPrMeta>;

const LineNo = z.number().int().min(1);
const CaseName = z.string().min(1).max(200);
const CaseNotes = z.string().max(2000);

/** Case row with the latest-run outcome ("expected N, got M"). */
export const EvalCaseRecord = EvalCase.extend({
  expectation: EvalExpectation,
  status: EvalCaseStatus,
  file: z.string().nullable(),
  start_line: z.number().int().nullable(),
  end_line: z.number().int().nullable(),
  severity: z.string().nullable(),
  category: z.string().nullable(),
  source_finding_id: z.string().nullable(),
  source_pr_id: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  latest: z
    .object({
      run_id: z.string(),
      outcome: EvalCaseOutcome,
      expected: z.number().int(),
      got: z.number().int(),
    })
    .nullable(),
});
export type EvalCaseRecord = z.infer<typeof EvalCaseRecord>;

/** Proposed (unsaved) case built from a finding. */
export const EvalCasePreview = z.object({
  name: CaseName,
  expectation: EvalExpectation,
  file: z.string(),
  start_line: LineNo,
  end_line: LineNo,
  severity: Severity,
  category: FindingCategory,
  title: z.string(),
  notes: CaseNotes.nullable(),
  input_diff: z.string(),
  input_meta: EvalPrMeta,
  agent_id: z.string(),
  agent_name: z.string().nullable(),
  source_finding_id: z.string(),
});
export type EvalCasePreview = z.infer<typeof EvalCasePreview>;

export const CreateEvalCaseBody = z.object({
  name: CaseName.optional(),
  start_line: LineNo.optional(),
  end_line: LineNo.optional(),
  notes: CaseNotes.optional(),
});
export type CreateEvalCaseBody = z.infer<typeof CreateEvalCaseBody>;

export const CreateEvalCaseResponse = z.object({
  case: EvalCaseRecord,
  created: z.boolean(),
});
export type CreateEvalCaseResponse = z.infer<typeof CreateEvalCaseResponse>;

/** PATCH body; unknown/read-only keys (e.g. input_diff) are stripped by zod. */
export const UpdateEvalCaseBody = z.object({
  name: CaseName.optional(),
  notes: CaseNotes.optional(),
  start_line: LineNo.optional(),
  end_line: LineNo.optional(),
  expectation: EvalExpectation.optional(),
  status: z.literal('confirmed').optional(),
});
export type UpdateEvalCaseBody = z.infer<typeof UpdateEvalCaseBody>;

const Ratio = z.number().min(0).max(1).nullable();

export const EvalMetrics = z.object({
  recall: Ratio,
  precision: Ratio,
  citation_accuracy: Ratio,
  invalid_citations: z.number().int(),
  unlabeled: z.number().int(),
});
export type EvalMetrics = z.infer<typeof EvalMetrics>;

export const EvalAgentConfigSnapshot = z.object({
  agent_version: z.number().int(),
  prompt_version: z.string(),
  system_prompt: z.string(),
  provider: z.string(),
  model: z.string(),
  strategy: z.string(),
  skills: z.array(z.object({ name: z.string(), content_hash: z.string() })),
});
export type EvalAgentConfigSnapshot = z.infer<typeof EvalAgentConfigSnapshot>;

export const EvalSuiteRun = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string().nullable(),
  status: EvalRunStatus,
  status_reason: EvalRunStatusReason.nullable(),
  dataset_version: z.string(),
  agent_config: EvalAgentConfigSnapshot,
  model: z.string(),
  metrics: EvalMetrics,
  passed: z.number().int(),
  total: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
});
export type EvalSuiteRun = z.infer<typeof EvalSuiteRun>;

export const EvalCaseResult = z.object({
  id: z.string(),
  case_id: z.string().nullable(),
  case_snapshot: z.object({
    name: z.string(),
    expectation: EvalExpectation,
    file: z.string(),
    start_line: z.number().int(),
    end_line: z.number().int(),
  }),
  outcome: EvalCaseOutcome,
  passed: z.boolean(),
  error_reason: z.string().nullable(),
  findings: z.array(z.object({ finding: Finding, classification: EvalFindingClassification })),
  expected_count: z.number().int(),
  got_count: z.number().int(),
  missed: z.boolean(),
  dropped: z.array(z.object({ finding: Finding, reason: z.string() })),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int(),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

export const EvalSuiteRunDetail = EvalSuiteRun.extend({
  results: z.array(EvalCaseResult),
});
export type EvalSuiteRunDetail = z.infer<typeof EvalSuiteRunDetail>;

export const StartEvalRunResponse = z.object({
  run_id: z.string(),
  status: z.literal('running'),
});
export type StartEvalRunResponse = z.infer<typeof StartEvalRunResponse>;

/** Dashboard agent-list row (agents that have eval cases). */
export const EvalAgentSummary = z.object({
  agent_id: z.string(),
  name: z.string(),
  model: z.string(),
  cases_total: z.number().int(),
  confirmed_total: z.number().int(),
  runs_total: z.number().int(),
  latest_run: EvalSuiteRun.nullable(),
});
export type EvalAgentSummary = z.infer<typeof EvalAgentSummary>;

export const EvalCaseList = z.object({ cases: z.array(EvalCaseRecord) });
export type EvalCaseList = z.infer<typeof EvalCaseList>;

export const EvalRunList = z.object({ runs: z.array(EvalSuiteRun) });
export type EvalRunList = z.infer<typeof EvalRunList>;

export const EvalAgentSummaryList = z.object({ agents: z.array(EvalAgentSummary) });
export type EvalAgentSummaryList = z.infer<typeof EvalAgentSummaryList>;

export const EvalOk = z.object({ ok: z.literal(true) });
export type EvalOk = z.infer<typeof EvalOk>;
