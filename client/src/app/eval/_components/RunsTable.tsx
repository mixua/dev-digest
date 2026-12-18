"use client";

import { useTranslations } from "next-intl";
import type { EvalSuiteRun } from "@devdigest/shared";
import { fmtCost, fmtPct, promptVersionLabel, shortHash } from "../../../components/eval";

interface Props {
  runs: EvalSuiteRun[];
  showAgent?: boolean;
  /** Present → a labelled checkbox column for Compare selection. */
  selected?: string[];
  onToggle?: (id: string) => void;
  onOpen: (id: string) => void;
}

const cell = { padding: "6px 8px", textAlign: "left", fontSize: 13 } as const;

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US");
}

/** Runs table: model, prompt version, short dataset version, cost + R/P/C and pass (AC-39/46). */
export function RunsTable({ runs, showAgent, selected, onToggle, onOpen }: Props) {
  const t = useTranslations("eval.dashboard.table");
  const tr = useTranslations("eval.run");
  const ts = useTranslations("eval.scope");
  return (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead>
        <tr style={{ color: "var(--text-muted)", fontSize: 11 }}>
          {onToggle && <th style={cell} />}
          {showAgent && <th style={cell}>{t("agent")}</th>}
          <th style={cell}>{t("ranAt")}</th>
          <th style={cell}>{t("status")}</th>
          <th style={cell}>{t("model")}</th>
          <th style={cell}>{t("prompt")}</th>
          <th style={cell}>{t("dataset")}</th>
          <th style={cell}>{t("recall")}</th>
          <th style={cell}>{t("precision")}</th>
          <th style={cell}>{t("citation")}</th>
          <th style={cell}>{t("passed")}</th>
          <th style={cell}>{t("cost")}</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const label = fmtDate(r.started_at);
          return (
            <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
              {onToggle && (
                <td style={cell}>
                  <input
                    type="checkbox"
                    aria-label={tr("selectForCompare", { label })}
                    checked={selected?.includes(r.id) ?? false}
                    onChange={() => onToggle(r.id)}
                  />
                </td>
              )}
              {showAgent && <td style={cell}>{r.agent_name ?? r.agent_id}</td>}
              <td style={cell}>
                <button
                  type="button"
                  onClick={() => onOpen(r.id)}
                  style={{ background: "none", border: 0, color: "var(--accent)", cursor: "pointer", padding: 0 }}
                >
                  {label}
                </button>
              </td>
              <td style={cell}>
                {tr(`status.${r.status}`)}
                {r.scope === "single_case" && <> · {ts("single_case")}</>}
              </td>
              <td style={cell}>{r.model}</td>
              <td style={cell}>{r.agent_config ? promptVersionLabel(r.agent_config.agent_version, r.agent_config.prompt_version) : "—"}</td>
              <td style={cell}>{shortHash(r.dataset_version)}</td>
              <td style={cell}>{fmtPct(r.metrics.recall)}</td>
              <td style={cell}>{fmtPct(r.metrics.precision)}</td>
              <td style={cell}>{fmtPct(r.metrics.citation_accuracy)}</td>
              <td style={cell}>
                {r.passed}/{r.total}
              </td>
              <td style={cell}>{fmtCost(r.cost_usd)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
