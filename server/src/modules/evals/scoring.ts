// Pure scoring: data in, data out. No I/O, no model calls (AC-33).

export interface ScoredCase {
  id: string;
  expectation: 'must_find' | 'must_not_flag';
  file: string;
  start_line: number;
  end_line: number;
}

export interface CaseRun {
  caseId: string;
  status: 'executed' | 'error' | 'skipped';
  /** Findings kept by the grounding gate. */
  kept: { file: string; start_line: number; end_line: number }[];
  droppedCount: number;
}

export type Classification = 'match' | 'false_positive' | 'unlabeled';
export type Outcome = 'pass' | 'fail' | 'error' | 'skipped';

export interface CaseScore {
  caseId: string;
  outcome: Outcome;
  passed: boolean;
  classifications: Classification[];
  /** must_find case without a match (incl. error/skipped). */
  missed: boolean;
  /** Kept findings inside the case's own zone. */
  got: number;
}

export interface RunMetrics {
  recall: number | null;
  precision: number | null;
  citation_accuracy: number | null;
  invalid_citations: number;
  unlabeled: number;
}

export interface RunScore {
  perCase: CaseScore[];
  metrics: RunMetrics;
  passed: number;
  total: number;
}

const ratio = (n: number, d: number): number | null => (d === 0 ? null : n / d);

// Inclusive overlap on the exact file path.
const inZone = (c: ScoredCase, f: CaseRun['kept'][number]): boolean =>
  f.file === c.file && f.start_line <= c.end_line && c.start_line <= f.end_line;

export function scoreCase(c: ScoredCase, run: CaseRun): CaseScore {
  if (run.status !== 'executed') {
    return {
      caseId: c.id,
      outcome: run.status,
      passed: false,
      classifications: [],
      missed: c.expectation === 'must_find',
      got: 0,
    };
  }
  const classifications = run.kept.map((f): Classification =>
    !inZone(c, f) ? 'unlabeled' : c.expectation === 'must_find' ? 'match' : 'false_positive',
  );
  const got = classifications.filter((k) => k !== 'unlabeled').length;
  const passed = c.expectation === 'must_find' ? got >= 1 : got === 0;
  return {
    caseId: c.id,
    outcome: passed ? 'pass' : 'fail',
    passed,
    classifications,
    missed: c.expectation === 'must_find' && got === 0,
    got,
  };
}

export type MetricDelta = Record<'recall' | 'precision' | 'citation_accuracy', number | null>;

const pts = (t: number | null, c: number | null): number | null => (t == null || c == null ? null : (t - c) * 100);

/** Treatment − control in percentage points; null when either side is n/a (AC-73). */
export function deltaMetrics(treatment: RunMetrics, control: RunMetrics): MetricDelta {
  return {
    recall: pts(treatment.recall, control.recall),
    precision: pts(treatment.precision, control.precision),
    citation_accuracy: pts(treatment.citation_accuracy, control.citation_accuracy),
  };
}

export function scoreRun(cases: ScoredCase[], runs: CaseRun[]): RunScore {
  const byId = new Map(runs.map((r) => [r.caseId, r]));
  const perCase = cases.map((c) =>
    scoreCase(c, byId.get(c.id) ?? { caseId: c.id, status: 'skipped', kept: [], droppedCount: 0 }),
  );

  const mustFind = cases.filter((c) => c.expectation === 'must_find');
  const found = perCase.filter((s, i) => cases[i]?.expectation === 'must_find' && s.passed).length;
  const all = perCase.flatMap((s) => s.classifications);
  const matches = all.filter((k) => k === 'match').length;
  const fps = all.filter((k) => k === 'false_positive').length;
  const kept = runs.reduce((n, r) => n + r.kept.length, 0);
  const dropped = runs.reduce((n, r) => n + r.droppedCount, 0);

  return {
    perCase,
    metrics: {
      recall: ratio(found, mustFind.length),
      precision: ratio(matches, matches + fps),
      citation_accuracy: ratio(kept, kept + dropped),
      invalid_citations: dropped,
      unlabeled: all.length - matches - fps,
    },
    passed: perCase.filter((s) => s.passed).length,
    total: cases.length,
  };
}
