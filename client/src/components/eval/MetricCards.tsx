"use client";

import { useTranslations } from "next-intl";
import type { EvalSuiteRun } from "@devdigest/shared";
import { delta, fmtPct, type MetricKey } from "./eval.utils";

interface Props {
  run: EvalSuiteRun;
  baseline?: EvalSuiteRun | null;
  datasetChanged?: boolean;
}

const CARDS: { key: MetricKey; label: string; hint?: string }[] = [
  { key: "recall", label: "recall" },
  { key: "precision", label: "precision" },
  { key: "citation_accuracy", label: "citationAccuracy", hint: "citationHint" },
];

const cardStyle = {
  border: "1px solid var(--border)",
  borderRadius: 8,
  padding: "10px 12px",
  minWidth: 120,
} as const;

/** Recall / Precision / Citation / Traces cards with deltas vs the baseline (AC-37/38). */
export function MetricCards({ run, baseline, datasetChanged }: Props) {
  const t = useTranslations("eval.metrics");
  return (
    <div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {CARDS.map(({ key, label, hint }) => {
          const d = delta(run, baseline, key);
          return (
            <div key={key} style={cardStyle}>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{t(label)}</div>
              <div style={{ fontSize: 22, fontWeight: 600 }}>{fmtPct(run.metrics[key])}</div>
              {hint && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{t(hint)}</div>}
              {d != null && d !== 0 && (
                <div style={{ fontSize: 12, color: d > 0 ? "var(--ok)" : "var(--crit)" }}>
                  {d > 0 ? t("up", { points: d }) : t("down", { points: -d })}
                </div>
              )}
            </div>
          );
        })}
        <div style={cardStyle}>
          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{t("tracesPassed")}</div>
          <div style={{ fontSize: 22, fontWeight: 600 }}>
            {run.passed}/{run.total}
          </div>
        </div>
      </div>
      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6 }}>
        {t("invalidCitations", { count: run.metrics.invalid_citations })} ·{" "}
        {t("unlabeled", { count: run.metrics.unlabeled })}
        {datasetChanged && <> · {t("datasetChanged")}</>}
      </div>
    </div>
  );
}
