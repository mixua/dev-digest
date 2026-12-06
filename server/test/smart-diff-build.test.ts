import { describe, it, expect } from 'vitest';
import { buildSmartDiff } from '../src/modules/reviews/smart-diff/build.js';

const files = [
  { path: 'README.md', additions: 1, deletions: 0 },
  { path: 'src/b.ts', additions: 5, deletions: 2 },
  { path: 'src/a.ts', additions: 3, deletions: 1 },
  { path: 'src/a.test.ts', additions: 4, deletions: 0 },
  { path: 'pnpm-lock.yaml', additions: 10, deletions: 10 },
];
const rev = (id: string, agentId: string, findings: [string, string, number, boolean?][], kind = 'review') => ({
  review: { id, prId: 'p', agentId, kind },
  findings: findings.map(([fid, file, startLine, dismissed]) => ({
    id: fid, file, startLine, dismissedAt: dismissed ? new Date() : null,
  })),
});
const find = (d: ReturnType<typeof buildSmartDiff>, path: string) =>
  d.groups.flatMap((g) => g.files).find((f) => f.path === path)!;

describe('buildSmartDiff', () => {
  it('no reviews: groups in role order, empty findings, total_lines', () => {
    const d = buildSmartDiff(files, []);
    expect(d.groups.map((g) => g.role)).toEqual(['core', 'tests', 'docs', 'boilerplate']);
    expect(d.groups[0]!.files.map((f) => f.path)).toEqual(['src/b.ts', 'src/a.ts']);
    expect(find(d, 'src/a.ts')).toMatchObject({ finding_lines: [], finding_ids: [] });
    expect(d.split_suggestion).toEqual({ too_big: false, total_lines: 36, proposed_splits: [] });
  });

  it('latest run per agent only, two agents counted, dismissed and summary excluded', () => {
    const d = buildSmartDiff(files, [
      rev('r2', 'A', [['f3', 'src/a.ts', 9], ['f4', 'src/a.ts', 2], ['fd', 'src/a.ts', 1, true]]),
      rev('r1', 'A', [['old', 'src/a.ts', 7]]),
      rev('r3', 'B', [['f5', 'src/a.ts', 2]]),
      rev('s1', 'C', [['sum', 'src/a.ts', 99]], 'summary'),
    ]);
    const a = find(d, 'src/a.ts');
    expect(a.finding_lines).toEqual([2, 9]);
    expect(a.finding_ids.sort()).toEqual(['f3', 'f4', 'f5']);
  });
});
