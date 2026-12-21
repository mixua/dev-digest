import type { FindingGroup, GroupTake, MultiAgentRunStatus } from '@devdigest/shared';

/** Token-Jaccard threshold for "same issue" titles (tuned after demo: 0.15). */
export const TITLE_SIMILARITY_THRESHOLD = 0.15;
/** Lines of slack when matching finding ranges. */
export const LINE_TOLERANCE = 1;

type Sev = 'CRITICAL' | 'WARNING' | 'SUGGESTION';
const SEV_RANK: Record<Sev, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

export interface GroupingFinding {
  id: string;
  file: string;
  start_line: number;
  end_line: number;
  severity: Sev;
  title: string;
}

/** One roster column, in display order. */
export interface GroupingColumn {
  run_id: string;
  agent_id: string | null;
  agent_name: string;
  status: MultiAgentRunStatus;
  findings: GroupingFinding[];
}

/** Lowercase alphanumeric tokens of length >= 3. */
export function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

interface Node {
  f: GroupingFinding;
  col: number;
  tokens: Set<string>;
}

/** Pure, deterministic cross-agent grouping of findings from `done` columns. */
export function groupFindings(columns: GroupingColumn[]): FindingGroup[] {
  const nodes: Node[] = [];
  columns.forEach((c, col) => {
    if (c.status !== 'done') return;
    for (const f of c.findings) nodes.push({ f, col, tokens: titleTokens(f.title) });
  });

  // union-find over matching pairs
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      if (
        a.f.file === b.f.file &&
        a.f.start_line <= b.f.end_line + LINE_TOLERANCE &&
        b.f.start_line <= a.f.end_line + LINE_TOLERANCE &&
        jaccard(a.tokens, b.tokens) >= TITLE_SIMILARITY_THRESHOLD
      ) {
        parent[find(i)] = find(j);
      }
    }
  }
  const comps = new Map<number, Node[]>();
  nodes.forEach((n, i) => {
    const r = find(i);
    const list = comps.get(r);
    if (list) list.push(n);
    else comps.set(r, [n]);
  });

  const groups: FindingGroup[] = [];
  for (const members of comps.values()) {
    const rep = [...members].sort(
      (a, b) =>
        SEV_RANK[b.f.severity] - SEV_RANK[a.f.severity] || a.col - b.col || a.f.start_line - b.f.start_line,
    )[0]!;

    const takes: GroupTake[] = columns.map((c) => {
      if (c.status === 'running') return { run_id: c.run_id, agent_name: c.agent_name, verdict: 'pending' };
      if (c.status !== 'done') return { run_id: c.run_id, agent_name: c.agent_name, verdict: 'failed' };
      const mine = members.filter((m) => columns[m.col]!.run_id === c.run_id);
      if (mine.length === 0) return { run_id: c.run_id, agent_name: c.agent_name, verdict: 'did_not_flag' };
      const top = mine.reduce((x, y) => (SEV_RANK[y.f.severity] > SEV_RANK[x.f.severity] ? y : x));
      return { run_id: c.run_id, agent_name: c.agent_name, verdict: top.f.severity };
    });

    const doneVerdicts = takes.filter((t) => columns.find((c) => c.run_id === t.run_id)!.status === 'done');
    const flagged = new Set(doneVerdicts.map((t) => t.verdict).filter((v) => v !== 'did_not_flag'));
    const isConflict = doneVerdicts.some((t) => t.verdict === 'did_not_flag') || flagged.size > 1;

    groups.push({
      id: members.map((m) => m.f.id).sort()[0]!,
      file: rep.f.file,
      line: Math.min(...members.map((m) => m.f.start_line)),
      title: rep.f.title,
      is_conflict: isConflict,
      members: members.map((m) => ({
        finding_id: m.f.id,
        run_id: columns[m.col]!.run_id,
        agent_id: columns[m.col]!.agent_id,
        agent_name: columns[m.col]!.agent_name,
        severity: m.f.severity,
        title: m.f.title,
        start_line: m.f.start_line,
        end_line: m.f.end_line,
      })),
      takes,
    });
  }

  return groups.sort(
    (a, b) =>
      Number(b.is_conflict) - Number(a.is_conflict) ||
      (a.file < b.file ? -1 : a.file > b.file ? 1 : 0) ||
      a.line - b.line ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
