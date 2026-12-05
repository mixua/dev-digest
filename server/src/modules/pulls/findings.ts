/** PR-list findings rollup — pure helpers: latest review per agent + severity sums. */

export type SevCounts = { critical: number; warning: number; suggestion: number };

export { latestReviewIdsPerAgent } from '../_shared/latest-reviews.js';

export function sumSeverity(reviewIds: string[], countsByReview: Map<string, SevCounts>): SevCounts {
  const total: SevCounts = { critical: 0, warning: 0, suggestion: 0 };
  for (const id of reviewIds) {
    const c = countsByReview.get(id);
    if (!c) continue;
    total.critical += c.critical;
    total.warning += c.warning;
    total.suggestion += c.suggestion;
  }
  return total;
}

/** Sum of known run costs over the picked runs; null when none has a cost. */
export function sumCost(runIds: string[], costByRun: Map<string, number | null>): number | null {
  let total: number | null = null;
  for (const id of runIds) {
    const c = costByRun.get(id);
    if (c != null) total = (total ?? 0) + c;
  }
  return total;
}
