import type { EvalCaseRecord } from "@devdigest/shared";

export type CaseStatus = "draft" | "neverRun" | "pass" | "fail" | "error" | "skipped";

/** Display status of a case row: draft, never run, or its latest outcome. */
export function caseStatus(c: EvalCaseRecord): CaseStatus {
  if (c.status === "draft") return "draft";
  return c.latest ? c.latest.outcome : "neverRun";
}

/** `X / Y passing` counts over confirmed cases. */
export function passingCounts(cases: EvalCaseRecord[]): { passing: number; total: number } {
  const confirmed = cases.filter((c) => c.status === "confirmed");
  return { passing: confirmed.filter((c) => c.latest?.outcome === "pass").length, total: confirmed.length };
}

/** `SEVERITY · category`, or null when the case has no labelled finding. */
export function severityCategory(c: EvalCaseRecord): string | null {
  return c.severity && c.category ? `${c.severity.toUpperCase()} · ${c.category}` : null;
}
