import { z } from 'zod';
import type { LineRange } from './input.js';
import { Risk, type RiskSeverity, type ReviewFocusItem } from '@devdigest/shared';

// Model output; `line` is loose so a bad line drops one item, not the whole call.
export const BriefModelOutput = z.object({
  summary: z.string(),
  risks: z.array(Risk),
  review_focus: z.array(z.object({ file: z.string(), line: z.number(), reason: z.string() })),
});
export type BriefModelOutput = z.infer<typeof BriefModelOutput>;

export type Dropped = { kind: 'risk' | 'review_focus'; reason: string; item: unknown };

export const MAX_FOCUS = 10;
const SEVERITY_RANK: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };

/** Strips leading `./`, `a/`, `b/` diff prefixes. */
export function normalizePath(p: string): string {
  return p.trim().replace(/^(?:\.\/|[ab]\/)+/, '');
}

export function groundBrief(
  output: BriefModelOutput,
  allowed: Set<string>,
  ranges: Map<string, LineRange[]> = new Map(),
): { risks: Risk[]; review_focus: ReviewFocusItem[]; dropped: Dropped[]; clamped: Dropped[] } {
  const dropped: Dropped[] = [];
  const clamped: Dropped[] = [];

  const risks: Risk[] = [];
  for (const r of output.risks) {
    const refs = r.file_refs.map(normalizePath).filter((p) => allowed.has(p));
    if (refs.length === 0) {
      dropped.push({ kind: 'risk', reason: 'no_valid_file_ref', item: r });
    } else {
      risks.push({ ...r, file_refs: refs });
    }
  }
  // Stable sort: model order kept within a severity.
  risks.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const focus: ReviewFocusItem[] = [];
  for (const f of output.review_focus) {
    const file = normalizePath(f.file);
    if (!allowed.has(file)) {
      dropped.push({ kind: 'review_focus', reason: 'unknown_file', item: f });
    } else if (!Number.isInteger(f.line) || f.line < 1) {
      dropped.push({ kind: 'review_focus', reason: 'bad_line', item: f });
    } else {
      const rs = ranges.get(file);
      if (rs?.length && !rs.some((g) => f.line >= g.start && f.line <= g.end)) {
        clamped.push({ kind: 'review_focus', reason: 'line_clamped', item: f });
        focus.push({ ...f, file, line: rs[0]!.start });
      } else {
        focus.push({ ...f, file });
      }
    }
  }
  for (const f of focus.slice(MAX_FOCUS)) {
    dropped.push({ kind: 'review_focus', reason: 'over_cap', item: f });
  }

  return { risks, review_focus: focus.slice(0, MAX_FOCUS), dropped, clamped };
}
