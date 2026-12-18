import type { EvalMetricsDelta } from "@devdigest/shared";

/** `+10 pts` / `−3 pts` / `±0 pts`; null → n/a (sign is text, never colour alone). */
export function fmtPts(d: number | null | undefined, none = "n/a"): string {
  return d == null ? none : `${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d)} pts`;
}

export const ARM_METRICS: { key: keyof EvalMetricsDelta; label: "recall" | "precision" | "citation" }[] = [
  { key: "recall", label: "recall" },
  { key: "precision", label: "precision" },
  { key: "citation_accuracy", label: "citation" },
];
