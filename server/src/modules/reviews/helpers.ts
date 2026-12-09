/**
 * Pure helpers for the review service (side-effect free; operate purely on
 * their arguments — no DB / network / `this`).
 */
import type { Finding } from '@devdigest/shared';
import type { FindingRow, ReviewRow } from './repository.js';

// reduceReviews + sliceDiff live in @devdigest/reviewer-core (pure engine logic
// shared with the CI runner); re-exported here for backward-compatible imports.
export { reduceReviews, sliceDiff } from '@devdigest/reviewer-core';

export interface ReviewDtoFinding extends Finding {
  review_id: string;
  accepted_at: string | null;
  dismissed_at: string | null;
  eval_case_id: string | null;
}

export interface ReviewDto {
  id: string;
  pr_id: string;
  agent_id: string | null;
  run_id: string | null;
  agent_name?: string | null;
  kind: 'summary' | 'review';
  verdict: string | null;
  summary: string | null;
  score: number | null;
  model: string | null;
  grounding?: string | null;
  created_at: string;
  findings: ReviewDtoFinding[];
}

/** A finding row plus the eval case (if any) created from it. */
export type FindingWithEval = FindingRow & { evalCaseId?: string | null };

export function findingRowToDto(row: FindingRow, evalCaseId: string | null = null): ReviewDtoFinding {
  return {
    id: row.id,
    severity: row.severity as Finding['severity'],
    category: row.category as Finding['category'],
    title: row.title,
    file: row.file,
    start_line: row.startLine,
    end_line: row.endLine,
    rationale: row.rationale,
    suggestion: row.suggestion ?? null,
    confidence: row.confidence,
    kind: (row.kind as Finding['kind']) ?? 'finding',
    trifecta_components: (row.trifectaComponents as Finding['trifecta_components']) ?? null,
    evidence: null,
    review_id: row.reviewId,
    accepted_at: row.acceptedAt?.toISOString() ?? null,
    dismissed_at: row.dismissedAt?.toISOString() ?? null,
    eval_case_id: evalCaseId,
  };
}

export function reviewToDto(
  review: ReviewRow,
  findings: FindingWithEval[],
  agentName?: string | null,
): ReviewDto {
  return {
    id: review.id,
    pr_id: review.prId,
    agent_id: review.agentId,
    run_id: review.runId,
    agent_name: agentName ?? null,
    kind: review.kind as 'summary' | 'review',
    verdict: review.verdict,
    summary: review.summary,
    score: review.score,
    model: review.model,
    created_at: review.createdAt.toISOString(),
    findings: findings.map((f) => findingRowToDto(f, f.evalCaseId ?? null)),
  };
}

export { taskLine, formatSkillForPrompt } from '../_shared/review-prompt.js';
