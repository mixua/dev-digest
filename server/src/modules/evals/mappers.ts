import type {
  EvalAgentConfigSnapshot,
  EvalAgentSummary,
  EvalCaseRecord,
  EvalCaseResult,
  EvalSuiteRun,
} from '@devdigest/shared';
import type { ConfigSnapshot } from './snapshot.js';
import type { EvalCaseRow, EvalRunRow, EvalResultRow } from './repository.js';

/** A `running` run older than cap (15 min) + 1 min margin reads as interrupted (AC-30). */
export const STALE_RUN_MS = 16 * 60 * 1000;

const EMPTY_CONFIG: EvalAgentConfigSnapshot = {
  agent_version: 0,
  prompt_version: '',
  system_prompt: '',
  provider: '',
  model: '',
  strategy: '',
  skills: [],
};

/** Stored agent_config is the raw `ConfigSnapshot`; map to the contract shape (contract shape also accepted). */
export function toConfigContract(raw: unknown): EvalAgentConfigSnapshot {
  if (!raw || typeof raw !== 'object') return EMPTY_CONFIG;
  const c = raw as Partial<ConfigSnapshot> & Partial<EvalAgentConfigSnapshot>;
  return {
    agent_version: c.version ?? c.agent_version ?? 0,
    prompt_version: c.promptHash ?? c.prompt_version ?? '',
    system_prompt: c.systemPrompt ?? c.system_prompt ?? '',
    provider: c.provider ?? '',
    model: c.model ?? '',
    strategy: c.strategy ?? '',
    skills: ((c.skills ?? []) as { name: string; hash?: string; content_hash?: string }[]).map((s) => ({
      name: s.name,
      content_hash: s.hash ?? s.content_hash ?? '',
    })),
  };
}

/** Latest result of a case, as joined onto the case list. */
export interface LatestResultRow {
  runId: string;
  outcome: EvalResultRow['outcome'];
  findings: unknown;
}

const expectedCount = (expectation: string): number => (expectation === 'must_find' ? 1 : 0);
// got = kept findings inside the case's own zone (not 'unlabeled')
export const gotCount = (findings: unknown): number =>
  asArray(findings).filter((f) => f.classification !== 'unlabeled').length;
const asArray = (v: unknown): { classification?: string }[] => (Array.isArray(v) ? v : []);

export function toCaseRecord(row: EvalCaseRow, latest: LatestResultRow | null): EvalCaseRecord {
  return {
    id: row.id,
    owner_kind: row.ownerKind,
    owner_id: row.ownerId,
    name: row.name,
    input_diff: row.inputDiff ?? '',
    input_files: row.inputFiles,
    input_meta: row.inputMeta,
    expected_output: row.expectedOutput,
    notes: row.notes,
    expectation: row.expectation,
    status: row.status,
    file: row.file,
    start_line: row.startLine,
    end_line: row.endLine,
    severity: row.severity,
    category: row.category,
    source_finding_id: row.sourceFindingId,
    source_pr_id: row.sourcePrId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
    latest: latest
      ? {
          run_id: latest.runId,
          outcome: latest.outcome,
          expected: expectedCount(row.expectation),
          got: gotCount(latest.findings),
        }
      : null,
  };
}

/** Presents a run; stale `running` becomes failed/interrupted, the row is never mutated (AC-30). */
export function toSuiteRun(
  row: EvalRunRow,
  agentName: string | null,
  now: Date = new Date(),
): EvalSuiteRun {
  const stale = row.status === 'running' && now.getTime() - row.ranAt.getTime() > STALE_RUN_MS;
  const config = toConfigContract(row.agentConfig);
  return {
    id: row.id,
    agent_id: row.agentId ?? '',
    agent_name: agentName,
    status: stale ? 'failed' : row.status,
    status_reason: stale ? 'interrupted' : ((row.statusReason as EvalSuiteRun['status_reason']) ?? null),
    dataset_version: row.datasetVersion ?? '',
    agent_config: config,
    model: row.model ?? config.model,
    metrics: {
      recall: row.recall,
      precision: row.precision,
      citation_accuracy: row.citationAccuracy,
      invalid_citations: row.invalidCitations ?? 0,
      unlabeled: row.unlabeled ?? 0,
    },
    passed: row.passed ?? 0,
    total: row.total ?? 0,
    tokens_in: row.tokensIn ?? 0,
    tokens_out: row.tokensOut ?? 0,
    cost_usd: row.costUsd,
    duration_ms: row.durationMs,
    started_at: row.ranAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

export function toCaseResult(row: EvalResultRow): EvalCaseResult {
  // jsonb columns are written by the executor in contract shape
  return {
    id: row.id,
    case_id: row.caseId,
    case_snapshot: row.caseSnapshot as EvalCaseResult['case_snapshot'],
    outcome: row.outcome,
    passed: row.passed,
    error_reason: row.errorReason,
    findings: row.findings as EvalCaseResult['findings'],
    expected_count: expectedCount((row.caseSnapshot as EvalCaseResult['case_snapshot']).expectation),
    got_count: gotCount(row.findings),
    missed: row.missed,
    dropped: row.dropped as EvalCaseResult['dropped'],
    tokens_in: row.tokensIn ?? 0,
    tokens_out: row.tokensOut ?? 0,
    cost_usd: row.costUsd,
    duration_ms: row.durationMs ?? 0,
  };
}

export interface AgentSummaryRow {
  agentId: string;
  name: string;
  model: string;
  casesTotal: number;
  confirmedTotal: number;
  runsTotal: number;
  latestRun: EvalRunRow | null;
}

export function toAgentSummary(row: AgentSummaryRow, now: Date = new Date()): EvalAgentSummary {
  return {
    agent_id: row.agentId,
    name: row.name,
    model: row.model,
    cases_total: row.casesTotal,
    confirmed_total: row.confirmedTotal,
    runs_total: row.runsTotal,
    latest_run: row.latestRun ? toSuiteRun(row.latestRun, row.name, now) : null,
  };
}
