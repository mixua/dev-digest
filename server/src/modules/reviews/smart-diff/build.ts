import type { SmartDiff, SmartDiffFile } from '@devdigest/shared';
import { latestReviewIdsPerAgent } from '../../_shared/latest-reviews.js';
import { classifyFile } from './classify.js';
import { SMART_DIFF_ROLE_ORDER } from './constants.js';

interface FileIn { path: string; additions: number; deletions: number }
interface ReviewIn {
  review: { id: string; prId: string; agentId: string | null; kind: string };
  findings: { id: string; file: string; startLine: number; dismissedAt: Date | null }[];
}

/** Pure: PR files + persisted reviews (newest-first) → grouped Smart Diff. */
export function buildSmartDiff(files: FileIn[], reviews: ReviewIn[]): SmartDiff {
  const runs = reviews.filter((r) => r.review.kind === 'review');
  const latest = new Set(
    [...latestReviewIdsPerAgent(runs.map((r) => r.review)).values()].flat(),
  );
  const byFile = new Map<string, { id: string; line: number }[]>();
  for (const { review, findings } of runs) {
    if (!latest.has(review.id)) continue;
    for (const f of findings) {
      if (f.dismissedAt != null) continue;
      const list = byFile.get(f.file) ?? [];
      list.push({ id: f.id, line: f.startLine });
      byFile.set(f.file, list);
    }
  }

  const groups = new Map<string, SmartDiffFile[]>();
  let total = 0;
  for (const f of files) {
    total += f.additions + f.deletions;
    const hits = byFile.get(f.path) ?? [];
    const role = classifyFile(f.path);
    const list = groups.get(role) ?? [];
    list.push({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      finding_lines: [...new Set(hits.map((h) => h.line))].sort((a, b) => a - b),
      finding_ids: hits.map((h) => h.id),
    });
    groups.set(role, list);
  }

  return {
    groups: SMART_DIFF_ROLE_ORDER.filter((r) => groups.has(r)).map((role) => ({
      role,
      files: groups.get(role)!,
    })),
    split_suggestion: { too_big: false, total_lines: total, proposed_splits: [] },
  };
}
