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

export const EvalCaseOrigin = z.enum(['finding', 'manual']);
export type EvalCaseOrigin = z.infer<typeof EvalCaseOrigin>;

export const EvalRunScope = z.enum(['all', 'single_case']);
export type EvalRunScope = z.infer<typeof EvalRunScope>;

export const EvalArm = z.enum(['agent', 'control', 'treatment']);
export type EvalArm = z.infer<typeof EvalArm>;

/** PR metadata frozen with the case (input_meta). */
export const EvalPrMeta = z.object({
  repo_full_name: z.string(),
  pr_number: z.number().int(),
  title: z.string(),
  author: z.string(),
  description: z.string().nullable(),
});
export type EvalPrMeta = z.infer<typeof EvalPrMeta>;

/** Meta of a manual (Case Editor) case: no repo / PR number / author. */
export const EvalManualMeta = z.object({
  title: z.string().nullable(),
  description: z.string().nullable(),
});
export type EvalManualMeta = z.infer<typeof EvalManualMeta>;

const LineNo = z.number().int().min(1);
const CaseName = z.string().min(1).max(200);
const CaseNotes = z.string().max(2000);

/** Case row with the latest-run outcome ("expected N, got M"). */
export const EvalCaseRecord = EvalCase.extend({
  expectation: EvalExpectation,
  status: EvalCaseStatus,
  origin: EvalCaseOrigin,
  input_meta: z.union([EvalPrMeta, EvalManualMeta]).nullable(),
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
  input_diff: z.string().min(1).max(200_000).optional(),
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

export const EvalMetricsDelta = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
});
export type EvalMetricsDelta = z.infer<typeof EvalMetricsDelta>;

export const EvalArmStats = z.object({
  metrics: EvalMetrics,
  passed: z.number().int(),
  total: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalArmStats = z.infer<typeof EvalArmStats>;

export const EvalSkillConfigSnapshot = z.object({
  baseline_prompt_hash: z.string(),
  baseline_prompt: z.string(),
  provider: z.string(),
  model: z.string(),
  skill: z.object({
    name: z.string(),
    version: z.number().int(),
    content_hash: z.string(),
    body: z.string(),
  }),
});
export type EvalSkillConfigSnapshot = z.infer<typeof EvalSkillConfigSnapshot>;

export const EvalSuiteRun = z.object({
  id: z.string(),
  owner_kind: z.enum(['agent', 'skill']),
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  skill_id: z.string().nullable(),
  skill_name: z.string().nullable(),
  scope: EvalRunScope,
  status: EvalRunStatus,
  status_reason: EvalRunStatusReason.nullable(),
  dataset_version: z.string(),
  agent_config: EvalAgentConfigSnapshot.nullable(),
  skill_config: EvalSkillConfigSnapshot.nullable(),
  arms: z
    .object({ control: EvalArmStats, treatment: EvalArmStats, delta: EvalMetricsDelta })
    .nullable(),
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
  arm: EvalArm,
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

export const StartEvalRunBody = z.object({ case_id: z.string().uuid().optional() });
export type StartEvalRunBody = z.infer<typeof StartEvalRunBody>;

/** Manual (Case Editor) case; the 60k fragment rule is `fragment_too_large` in the service. */
export const ManualEvalCaseBody = z.object({
  name: CaseName,
  input_diff: z.string().min(1).max(200_000),
  expectation: EvalExpectation,
  start_line: LineNo,
  end_line: LineNo,
  severity: Severity.optional(),
  category: FindingCategory.optional(),
  notes: CaseNotes.optional(),
  pr_title: z.string().optional(),
  pr_description: z.string().optional(),
});
export type ManualEvalCaseBody = z.infer<typeof ManualEvalCaseBody>;

export const FindingDryRunBody = z.object({
  name: CaseName.optional(),
  start_line: LineNo.optional(),
  end_line: LineNo.optional(),
});
export type FindingDryRunBody = z.infer<typeof FindingDryRunBody>;

export const EvalDryRunResult = z.object({
  outcome: EvalCaseOutcome,
  passed: z.boolean(),
  expected: z.number().int(),
  got: z.number().int(),
  findings: z.array(z.object({ finding: Finding, classification: EvalFindingClassification })),
  dropped: z.array(z.object({ finding: Finding, reason: z.string() })),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int(),
  model: z.string(),
  calls: z.literal(1),
});
export type EvalDryRunResult = z.infer<typeof EvalDryRunResult>;

/** Skill-list row (skills that have eval cases). */
export const EvalSkillSummary = z.object({
  skill_id: z.string(),
  name: z.string(),
  cases_total: z.number().int(),
  confirmed_total: z.number().int(),
  runs_total: z.number().int(),
  latest_run: EvalSuiteRun.nullable(),
});
export type EvalSkillSummary = z.infer<typeof EvalSkillSummary>;

export const EvalSkillSummaryList = z.object({ skills: z.array(EvalSkillSummary) });
export type EvalSkillSummaryList = z.infer<typeof EvalSkillSummaryList>;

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
