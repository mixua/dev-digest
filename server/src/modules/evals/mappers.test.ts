import { describe, it, expect } from 'vitest';
import { toSuiteRun, toCaseRecord, toCaseResult, STALE_RUN_MS } from './mappers.js';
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
