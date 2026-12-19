// Covers:
// - groupFindings clusters the real 3-agent demo fixture into exactly 5 groups
// - findings on adjacent lines (±1) group; lines 2 apart do not
// - same lines but unrelated titles stay separate
// - findings in different files never group
// - findings from non-`done` columns are excluded
// - titleTokens / jaccard basics
import { describe, it, expect } from 'vitest';
import type { MultiAgentRunStatus } from '@devdigest/shared';
import {
  groupFindings,
  jaccard,
  titleTokens,
  type GroupingColumn,
  type GroupingFinding,
} from './multi-agent-grouping.js';

const FILE = 'server/src/modules/reviews/routes.ts';

const makeFinding = (
  id: string,
  start: number,
  end: number,
  title: string,
  file = FILE,
): GroupingFinding => ({ id, file, start_line: start, end_line: end, severity: 'WARNING', title });

const makeColumn = (
  name: string,
  findings: GroupingFinding[],
  status: MultiAgentRunStatus = 'done',
): GroupingColumn => ({
  run_id: `run-${name}`,
  agent_id: `agent-${name}`,
  agent_name: name,
  status,
  findings,
});

/** Member finding ids per group, order-independent. */
const memberSets = (cols: GroupingColumn[]) =>
  groupFindings(cols)
    .map((g) => g.members.map((m) => m.finding_id).sort())
    .sort((a, b) => a[0]!.localeCompare(b[0]!));

const SAME = 'Unvalidated input reaches database query';

describe('groupFindings', () => {
  it('groups the demo fixture into exactly 5 groups', () => {
    const f = makeFinding;
    const cols = [
      makeColumn('Security', [
        f('s-https', 153, 153, 'Webhook URL accepts non-HTTPS schemes and arbitrary hosts'),
        f('s-ssrf', 172, 172, 'Server-Side Request Forgery (SSRF) via unvalidated webhook URL'),
        f('s-err', 172, 185, 'Fetch errors and non-2xx webhook responses are silently ignored'),
      ]),
      makeColumn('Performance', [
        f('p-share', 14, 14, '`ShareBody` accepts any string, not a valid URL — malformed input reaches `fetch()`'),
        f('p-err', 174, 188, 'Webhook fetch errors are silently swallowed — caller always receives `{ ok: true }`'),
        f('p-timeout', 174, 181, 'No timeout on the outbound webhook fetch — event-loop / connection-pool starvation'),
        f('p-ssrf', 174, 181, 'Server-Side Request Forgery (SSRF): user-supplied URL fetched without any restriction'),
      ]),
      makeColumn('General', [
        f('g-share', 15, 15, '`ShareBody` accepts any string, not just valid URLs — `z.string().url()` should be used'),
        f('g-ssrf', 172, 180, 'Unvalidated user-supplied URL enables SSRF against internal services'),
        f('g-err', 172, 185, 'Webhook fetch errors are unhandled — non-2xx responses silently return `{ ok: true }`'),
      ]),
    ];

    // 10 findings collapse into: SSRF x3, ShareBody x2, fetch-errors x3, timeout alone, non-HTTPS alone
    expect(memberSets(cols)).toEqual(
      [
        ['g-ssrf', 'p-ssrf', 's-ssrf'],
        ['g-share', 'p-share'],
        ['g-err', 'p-err', 's-err'],
        ['p-timeout'],
        ['s-https'],
      ].sort((a, b) => a[0]!.localeCompare(b[0]!)),
    );
  });

  it('groups lines 1 apart but not 2 apart', () => {
    const adjacent = [
      makeColumn('A', [makeFinding('a', 10, 10, SAME)]),
      makeColumn('B', [makeFinding('b', 11, 11, SAME)]),
    ];
    // ranges within ±1 line merge
    expect(groupFindings(adjacent)).toHaveLength(1);

    const apart = [
      makeColumn('A', [makeFinding('a', 10, 10, SAME)]),
      makeColumn('B', [makeFinding('b', 12, 12, SAME)]),
    ];
    // ranges 2 lines apart stay separate
    expect(groupFindings(apart)).toHaveLength(2);
  });

  it('keeps same-line findings with unrelated titles separate', () => {
    const cols = [
      makeColumn('A', [makeFinding('a', 5, 5, 'Missing authentication check')]),
      makeColumn('B', [makeFinding('b', 5, 5, 'Slow nested loop allocates repeatedly')]),
    ];
    // unrelated titles must not merge even on identical lines
    expect(groupFindings(cols)).toHaveLength(2);
  });

  it('never groups findings from different files', () => {
    const cols = [
      makeColumn('A', [makeFinding('a', 5, 5, SAME, 'a.ts')]),
      makeColumn('B', [makeFinding('b', 5, 5, SAME, 'b.ts')]),
    ];
    // identical title and lines in different files stay separate
    expect(groupFindings(cols)).toHaveLength(2);
  });

  it('excludes findings from non-done columns', () => {
    const cols = [
      makeColumn('A', [makeFinding('a', 5, 5, SAME)]),
      makeColumn('B', [makeFinding('b', 5, 5, SAME)], 'failed'),
      makeColumn('C', [makeFinding('c', 5, 5, SAME)], 'running'),
    ];
    // only the done column's finding appears in any group
    expect(memberSets(cols)).toEqual([['a']]);
  });
});

describe('titleTokens / jaccard', () => {
  it('lowercases, splits on non-alphanumerics and drops tokens shorter than 3', () => {
    // "is" and "a" are dropped; case is folded
    expect([...titleTokens('SSRF is a Risk!')].sort()).toEqual(['risk', 'ssrf']);
  });

  it('computes intersection over union, 0 for empty sets', () => {
    // {a,b} vs {b,c}: 1 shared / 3 total
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3);
    // two empty sets have no similarity
    expect(jaccard(new Set(), new Set())).toBe(0);
  });
});
