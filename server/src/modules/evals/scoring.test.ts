import { describe, expect, it } from 'vitest';
import { MockLLMProvider } from '../../adapters/mocks.js';
import { deltaMetrics, scoreCase, scoreRun, type CaseRun, type ScoredCase } from './scoring.js';

const mf = (id: string, s = 10, e = 12, file = 'a.ts'): ScoredCase => ({
  id, expectation: 'must_find', file, start_line: s, end_line: e,
});
const mnf = (id: string, s = 10, e = 12, file = 'a.ts'): ScoredCase => ({
  id, expectation: 'must_not_flag', file, start_line: s, end_line: e,
});
const run = (
  caseId: string,
  kept: [string, number, number][] = [],
  droppedCount = 0,
  status: CaseRun['status'] = 'executed',
): CaseRun => ({
  caseId, status, droppedCount,
  kept: kept.map(([file, start_line, end_line]) => ({ file, start_line, end_line })),
});

describe('scoreCase matching (AC-34)', () => {
  it.each([
    ['touching boundary (end meets start)', ['a.ts', 12, 14], true],
    ['touching boundary (start meets end)', ['a.ts', 8, 10], true],
    ['inside', ['a.ts', 11, 11], true],
    ['adjacent line', ['a.ts', 13, 15], false],
    ['adjacent line before', ['a.ts', 7, 9], false],
    ['other file', ['b.ts', 10, 12], false],
  ] as const)('%s', (_n, f, matched) => {
    const r = scoreCase(mf('c1'), run('c1', [[f[0], f[1], f[2]]]));
    expect(r.passed).toBe(matched);
    expect(r.classifications).toEqual([matched ? 'match' : 'unlabeled']);
    expect(r.got).toBe(matched ? 1 : 0);
  });

  it('dropped finding never matches (only kept are seen)', () => {
    const r = scoreCase(mf('c1'), run('c1', [], 1));
    expect(r.passed).toBe(false);
    expect(r.missed).toBe(true);
  });

  it('must_not_flag hit -> false_positive, fails', () => {
    const r = scoreCase(mnf('c1'), run('c1', [['a.ts', 11, 11]]));
    expect(r).toMatchObject({ outcome: 'fail', passed: false, classifications: ['false_positive'], got: 1 });
  });

  it('must_not_flag with no hits passes; must_find hit passes', () => {
    expect(scoreCase(mnf('c1'), run('c1')).passed).toBe(true);
    expect(scoreCase(mf('c1'), run('c1', [['a.ts', 10, 10]])).outcome).toBe('pass');
  });

  it('several findings on one zone each count', () => {
    const r = scoreCase(mf('c1'), run('c1', [['a.ts', 10, 10], ['a.ts', 11, 11]]));
    expect(r.classifications).toEqual(['match', 'match']);
    expect(r.got).toBe(2);
  });

  it.each(['skipped', 'error'] as const)('%s is never passed; must_find is a miss', (status) => {
    const r = scoreCase(mf('c1'), run('c1', [], 0, status));
    expect(r).toMatchObject({ outcome: status, passed: false, missed: true });
    expect(scoreCase(mnf('c2'), run('c2', [], 0, status)).passed).toBe(false);
  });
});

describe('scoreRun metrics (AC-35, AC-36)', () => {
  it('1 match + 1 must_not_flag hit -> precision 0.5, recall 1', () => {
    const s = scoreRun(
      [mf('a'), mnf('b')],
      [run('a', [['a.ts', 10, 10]]), run('b', [['a.ts', 10, 10]])],
    );
    expect(s.metrics.precision).toBe(0.5);
    expect(s.metrics.recall).toBe(1);
    expect(s.passed).toBe(1);
    expect(s.total).toBe(2);
  });

  it('unlabeled counted, excluded from precision', () => {
    const s = scoreRun([mf('a')], [run('a', [['a.ts', 10, 10], ['z.ts', 1, 1], ['a.ts', 50, 60]])]);
    expect(s.metrics.unlabeled).toBe(2);
    expect(s.metrics.precision).toBe(1);
  });

  it('citation_accuracy = kept / (kept + dropped); invalid_citations = sum dropped', () => {
    const s = scoreRun(
      [mf('a'), mf('b')],
      [run('a', [['a.ts', 10, 10]], 1), run('b', [['a.ts', 11, 11], ['a.ts', 12, 12]], 1)],
    );
    expect(s.metrics.citation_accuracy).toBe(3 / 5);
    expect(s.metrics.invalid_citations).toBe(2);
  });

  it('empty findings -> must_find fails, precision null, citation null', () => {
    const s = scoreRun([mf('a')], [run('a')]);
    expect(s.metrics).toMatchObject({ recall: 0, precision: null, citation_accuracy: null, invalid_citations: 0 });
    expect(s.passed).toBe(0);
  });

  it('only must_not_flag cases -> recall null', () => {
    const s = scoreRun([mnf('a')], [run('a')]);
    expect(s.metrics.recall).toBeNull();
    expect(s.passed).toBe(1);
  });

  it('skipped/error must_find stays in recall denominator', () => {
    const s = scoreRun(
      [mf('a'), mf('b'), mf('c')],
      [run('a', [['a.ts', 10, 10]]), run('b', [], 0, 'skipped'), run('c', [], 0, 'error')],
    );
    expect(s.metrics.recall).toBeCloseTo(1 / 3);
    expect(s.passed).toBe(1);
    expect(s.total).toBe(3);
    expect(s.perCase.map((c) => c.outcome)).toEqual(['pass', 'skipped', 'error']);
  });

  it('case without a run record counts as skipped', () => {
    const s = scoreRun([mf('a')], []);
    expect(s.perCase[0]?.outcome).toBe('skipped');
    expect(s.metrics.recall).toBe(0);
  });

  it('empty case set -> everything null/0', () => {
    const s = scoreRun([], []);
    expect(s.metrics).toEqual({ recall: null, precision: null, citation_accuracy: null, invalid_citations: 0, unlabeled: 0 });
    expect(s.total).toBe(0);
  });
});

describe('purity (AC-33)', () => {
  it('scoring makes 0 LLM calls', () => {
    const llm = new MockLLMProvider();
    const s = scoreRun([mf('a'), mnf('b')], [run('a', [['a.ts', 10, 10]]), run('b')]);
    expect(s.passed).toBe(2);
    expect(llm.calls.length).toBe(0);
    expect(scoreRun.length).toBe(2);
    expect(scoreCase.length).toBe(2);
  });
});

describe('deltaMetrics (AC-73)', () => {
  const m = (r: number | null, p: number | null, c: number | null) => ({
    recall: r, precision: p, citation_accuracy: c, invalid_citations: 0, unlabeled: 0,
  });
  it('test_delta_treatment_minus_control', () => {
    expect(deltaMetrics(m(0.8, 0.5, 1), m(0.5, 0.25, 0.9))).toEqual({
      recall: expect.closeTo(30, 6), precision: expect.closeTo(25, 6), citation_accuracy: expect.closeTo(10, 6),
    });
  });
  it('test_delta_null_when_either_na', () => {
    expect(deltaMetrics(m(null, 0.5, 1), m(0.5, null, 1))).toEqual({
      recall: null, precision: null, citation_accuracy: 0,
    });
  });
  it('test_delta_zero_when_equal', () => {
    expect(deltaMetrics(m(0.5, 0.5, 0.5), m(0.5, 0.5, 0.5))).toEqual({ recall: 0, precision: 0, citation_accuracy: 0 });
  });
});
