import type { EvalSuiteRun } from "@devdigest/shared";

export type MetricKey = "recall" | "precision" | "citation_accuracy";

/** Ratio (0..1) as "87%"; null (denominator 0) as "n/a". */
export function fmtPct(v: number | null | undefined): string {
  return v == null ? "n/a" : `${Math.round(v * 100)}%`;
}

export function shortHash(h: string, n = 7): string {
  return h.slice(0, n);
}

/** `v7 · a1b2c3d` */
export function promptVersionLabel(agentVersion: number, promptVersion: string): string {
  return `v${agentVersion} · ${shortHash(promptVersion)}`;
}

export function fmtCost(v: number | null | undefined): string {
  if (v == null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(v);
}

/** Newer − older in percentage points; null if a side is n/a or the datasets differ. */
export function delta(
  newer: EvalSuiteRun,
  older: EvalSuiteRun | null | undefined,
  key: MetricKey,
): number | null {
  if (!older || newer.dataset_version !== older.dataset_version) return null;
  const a = newer.metrics[key];
  const b = older.metrics[key];
  if (a == null || b == null) return null;
  return Math.round((a - b) * 100);
}

/** Earlier completed/partial runs of `runs` (newest first), nearest first. */
function earlierFinished(runs: EvalSuiteRun[], run: EvalSuiteRun): EvalSuiteRun[] {
  const i = runs.findIndex((r) => r.id === run.id);
  const earlier = i >= 0 ? runs.slice(i + 1) : runs.filter((r) => r.started_at < run.started_at);
  return earlier.filter((r) => r.status === "completed" || r.status === "partial");
}

/** Delta baseline: latest earlier finished run with the same dataset_version (A4). */
export function previousComparable(runs: EvalSuiteRun[], run: EvalSuiteRun): EvalSuiteRun | null {
  return earlierFinished(runs, run).find((r) => r.dataset_version === run.dataset_version) ?? null;
}

/** True when the immediately preceding finished run used a different dataset. */
export function datasetChanged(runs: EvalSuiteRun[], run: EvalSuiteRun): boolean {
  const prev = earlierFinished(runs, run)[0];
  return !!prev && prev.dataset_version !== run.dataset_version;
}
