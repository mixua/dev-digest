import { describe, it, expect } from 'vitest';
import { toSuiteRun, toCaseRecord, toCaseResult, toSkillSummary, STALE_RUN_MS } from './mappers.js';
import type { EvalRunRow, EvalCaseRow, EvalResultRow } from './repository.js';

const now = new Date('2026-12-09T12:00:00Z');
const run = (ageMs: number, status: EvalRunRow['status'] = 'running'): EvalRunRow =>
  ({
    id: 'r1', agentId: 'a1', status, statusReason: null, ranAt: new Date(now.getTime() - ageMs),
    finishedAt: null, agentConfig: null, datasetVersion: 'v', model: 'm',
  }) as EvalRunRow;
const caseRow = {
  id: 'c1', ownerKind: 'agent', ownerId: 'a1', name: 'n', expectation: 'must_find',
  createdAt: now, updatedAt: now,
} as EvalCaseRow;

describe('toSuiteRun stale derivation (AC-30)', () => {
  it('presents running > 16 min as failed/interrupted without mutating the row', () => {
    const row = run(STALE_RUN_MS + 1000);
    const out = toSuiteRun(row, 'A', now);
    expect(out.status).toBe('failed');
    expect(out.status_reason).toBe('interrupted');
    expect(row.status).toBe('running');
    expect(row.statusReason).toBeNull();
  });
  it('keeps running <= 16 min and never rewrites finished runs', () => {
    expect(toSuiteRun(run(STALE_RUN_MS - 1000), 'A', now).status).toBe('running');
    expect(toSuiteRun(run(STALE_RUN_MS * 5, 'completed'), 'A', now).status).toBe('completed');
  });
});

describe('toCaseRecord latest', () => {
  it('maps a latest skipped result to outcome skipped (not never-run)', () => {
    const rec = toCaseRecord(caseRow, { runId: 'r1', outcome: 'skipped', findings: [] });
    expect(rec.latest).toEqual({ run_id: 'r1', outcome: 'skipped', expected: 1, got: 0 });
  });
  it('counts in-zone findings as got; null latest when never run', () => {
    const rec = toCaseRecord(caseRow, {
      runId: 'r1', outcome: 'pass',
      findings: [{ classification: 'match' }, { classification: 'unlabeled' }],
    });
    expect(rec.latest?.got).toBe(1);
    expect(toCaseRecord(caseRow, null).latest).toBeNull();
  });
});

describe('toCaseResult counts', () => {
  it('expected by expectation; got excludes unlabeled findings', () => {
    const mk = (expectation: string) =>
      toCaseResult({
        id: 'x', caseId: 'c', caseSnapshot: { expectation }, outcome: 'pass', passed: true, errorReason: null,
        findings: [{ classification: 'match' }, { classification: 'unlabeled' }, { classification: 'false_positive' }],
        missed: false, dropped: [], tokensIn: 0, tokensOut: 0, costUsd: null, durationMs: 0,
      } as unknown as EvalResultRow);
    expect(mk('must_find')).toMatchObject({ expected_count: 1, got_count: 2 });
    expect(mk('must_not_flag').expected_count).toBe(0);
  });
});

describe('amendment 2 mapping', () => {
  const skillRun = {
    ...run(1000, 'completed'), agentId: null, ownerKind: 'skill', skillId: 's1', scope: 'all',
    recall: 1, precision: 0.5, citationAccuracy: 1, invalidCitations: 0, unlabeled: 0,
    controlMetrics: { recall: 0.5, precision: 0.5, citation_accuracy: 1, invalid_citations: 0, unlabeled: 0 },
    deltaMetrics: { recall: 50, precision: 0, citation_accuracy: 0 },
    armStats: {
      control: { passed: 1, total: 2, tokens_in: 1, tokens_out: 1, cost_usd: null },
      treatment: { passed: 2, total: 2, tokens_in: 2, tokens_out: 2, cost_usd: 0.1 },
    },
    skillConfig: { model: 'sm' }, model: null,
  } as unknown as EvalRunRow;

  it('test_skill_run_maps_arms_and_delta', () => {
    const out = toSuiteRun(skillRun, null, now, 'Sk');
    expect(out).toMatchObject({ owner_kind: 'skill', agent_id: null, skill_id: 's1', skill_name: 'Sk', agent_config: null, model: 'sm' });
    expect(out.arms?.treatment.metrics.recall).toBe(1);
    expect(out.arms?.control.metrics.recall).toBe(0.5);
    expect(out.arms?.delta.recall).toBe(50);
    expect(out.arms?.treatment.passed).toBe(2);
  });
  it('test_single_case_scope_mapped', () => {
    expect(toSuiteRun({ ...run(1000), scope: 'single_case', ownerKind: 'agent' } as EvalRunRow, 'A', now))
      .toMatchObject({ scope: 'single_case', owner_kind: 'agent', arms: null, skill_id: null });
  });
  it('test_manual_case_origin_and_null_meta', () => {
    const rec = toCaseRecord({ ...caseRow, origin: 'manual', inputMeta: null } as EvalCaseRow, null);
    expect(rec).toMatchObject({ origin: 'manual', input_meta: null });
  });
  it('maps arm on results and skill summaries', () => {
    const r = toCaseResult({
      id: 'x', caseId: 'c', arm: 'control', caseSnapshot: { expectation: 'must_find' }, outcome: 'pass', passed: true,
      errorReason: null, findings: [], missed: false, dropped: [], tokensIn: 0, tokensOut: 0, costUsd: null, durationMs: 0,
    } as unknown as EvalResultRow);
    expect(r.arm).toBe('control');
    const sum = toSkillSummary({ skillId: 's1', name: 'Sk', casesTotal: 2, confirmedTotal: 1, runsTotal: 3, latestRun: skillRun }, now);
    expect(sum).toMatchObject({ skill_id: 's1', cases_total: 2, runs_total: 3 });
    expect(sum.latest_run?.skill_name).toBe('Sk');
  });
});
