import type { ReviewRecord, Verdict } from "@devdigest/shared";

export interface VerdictBannerProps {
  verdict: Verdict;
  summary: string | null;
  score: number | null;
  findingsCount: number;
  blockers: number;
  agentName: string | null | undefined;
}

/** Banner props for a review; null when it has no verdict. */
export function verdictBannerProps(review: ReviewRecord): VerdictBannerProps | null {
  if (!review.verdict) return null;
  const blockers = review.findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length;
  return {
    verdict: review.verdict as Verdict,
    summary: review.summary,
    score: review.score,
    findingsCount: review.findings.length,
    blockers,
    agentName: review.agent_name,
  };
}
