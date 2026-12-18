"use client";

import { useTranslations } from "next-intl";
import type { EvalSuiteRun } from "@devdigest/shared";
import { fmtCost, fmtPct } from "@/components/eval";
import { ARM_METRICS, fmtPts } from "./skill-evals.utils";

const cell = { padding: "6px 8px", textAlign: "left", fontSize: 13 } as const;

/** Control vs treatment metrics + Δ, traces passed and cost per arm (AC-70/73). */
export function ArmsTable({ run }: { run: EvalSuiteRun }) {
  const t = useTranslations("eval.skillEvals");
  const arms = run.arms;
  if (!arms) return null;
  return (
    <table style={{ borderCollapse: "collapse" }}>
      <thead>
        <tr style={{ color: "var(--text-muted)", fontSize: 11 }}>
          <th style={cell} />
          <th style={cell}>{t("arms.control")}</th>
          <th style={cell}>{t("arms.treatment")}</th>
          <th style={cell}>{t("arms.delta")}</th>
        </tr>
      </thead>
      <tbody>
        {ARM_METRICS.map(({ key, label }) => (
          <tr key={key} style={{ borderTop: "1px solid var(--border)" }}>
            <td style={cell}>{t(`metric.${label}`)}</td>
            <td style={cell}>{fmtPct(arms.control.metrics[key])}</td>
            <td style={cell}>{fmtPct(arms.treatment.metrics[key])}</td>
            <td style={cell}>{fmtPts(arms.delta[key])}</td>
          </tr>
        ))}
        <tr style={{ borderTop: "1px solid var(--border)" }}>
          <td style={cell}>{t("tracesPassed")}</td>
          <td style={cell}>{t("tracesPassedValue", { passed: arms.control.passed, total: arms.control.total })}</td>
          <td style={cell}>{t("tracesPassedValue", { passed: arms.treatment.passed, total: arms.treatment.total })}</td>
          <td style={cell} />
        </tr>
        <tr style={{ borderTop: "1px solid var(--border)" }}>
          <td style={cell}>{t("cost")}</td>
          <td style={cell}>{fmtCost(arms.control.cost_usd)}</td>
          <td style={cell}>{fmtCost(arms.treatment.cost_usd)}</td>
          <td style={cell} />
        </tr>
      </tbody>
    </table>
  );
}
