"use client";

import { useTranslations } from "next-intl";
import type { EvalDryRunResult } from "@devdigest/shared";
import { fmtCost } from "./eval.utils";

const num = (n: number) => n.toLocaleString("en-US");

/** Result of one dry-run: nothing here was persisted. Model output renders as text only. */
export function DryRunResult({ result, outdated }: { result: EvalDryRunResult; outdated?: boolean }) {
  const t = useTranslations("eval.dryRun");
  return (
    <section
      aria-label={t("title")}
      style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, opacity: outdated ? 0.7 : 1 }}
    >
      <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong style={{ color: result.passed ? "var(--ok)" : "var(--crit)" }}>
          {t(`outcome.${result.outcome}`)}
        </strong>
        <span>{t("expectedGot", { expected: result.expected, got: result.got })}</span>
        {outdated && (
          <span role="status" style={{ color: "var(--text-muted)" }}>
            {t("outdated")}
          </span>
        )}
      </div>
      <div style={{ marginTop: 8 }}>
        <strong>{t("keptHeading")}</strong>
        {result.findings.length === 0 ? (
          <div style={{ color: "var(--text-muted)" }}>{t("noFindings")}</div>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {result.findings.map(({ finding, classification }) => (
              <li key={finding.id}>
                {finding.title} — {t(`classification.${classification}`)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {result.dropped.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <strong>{t("droppedHeading")}</strong>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {result.dropped.map(({ finding, reason }) => (
              <li key={finding.id}>{t("droppedReason", { title: finding.title, reason })}</li>
            ))}
          </ul>
        </div>
      )}
      <div style={{ marginTop: 8, display: "flex", gap: 12, flexWrap: "wrap", color: "var(--text-muted)", fontSize: 12 }}>
        <span>{t("tokens", { tokensIn: num(result.tokens_in), tokensOut: num(result.tokens_out) })}</span>
        <span>{t("cost", { cost: fmtCost(result.cost_usd) })}</span>
        <span>{t("duration", { seconds: (result.duration_ms / 1000).toFixed(1) })}</span>
        <span>{t("model", { model: result.model })}</span>
      </div>
      <div style={{ marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>{t("notSaved")}</div>
    </section>
  );
}
