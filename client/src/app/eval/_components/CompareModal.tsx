"use client";

import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { RunMeta, delta, fmtCost, fmtPct, type MetricKey } from "../../../components/eval";
import { useEvalRun } from "../../../lib/hooks/evals";
import { diffLines } from "@/components/eval/prompt-diff";

const ROWS: { key: MetricKey; label: string }[] = [
  { key: "recall", label: "recallShort" },
  { key: "precision", label: "precisionShort" },
  { key: "citation_accuracy", label: "citationShort" },
];

const cell = { padding: "6px 8px", textAlign: "left", fontSize: 13 } as const;
const MARK = { same: " ", add: "+", del: "−" } as const;

function fmtDelta(d: number | null, none: string): string {
  return d == null ? none : `${d > 0 ? "+" : d < 0 ? "−" : "±"}${Math.abs(d)} pts`;
}

/** Exactly two runs, older → newer (AC-41..43). Never merged into one series. */
export function CompareModal({ runIds, onClose }: { runIds: [string, string]; onClose: () => void }) {
  const t = useTranslations("eval.compare");
  const tm = useTranslations("eval.metrics");
  const a = useEvalRun(runIds[0]).data;
  const b = useEvalRun(runIds[1]).data;
  const ready = a && b;
  const [older, newer] = ready ? orderRuns(a, b) : [null, null];

  return (
    <Modal width={860} title={t("title")} onClose={onClose}>
      <div style={{ padding: "12px 24px", display: "grid", gap: 14 }}>
        {!ready && <div role="status">{t("loading")}</div>}
        {older && newer && (
          <>
            {older.dataset_version !== newer.dataset_version && <div role="alert" style={alertStyle}>{t("datasetWarning")}</div>}
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ color: "var(--text-muted)", fontSize: 11 }}>
                  <th style={cell}>{t("metric")}</th>
                  <th style={cell}>
                    {t("older")} <RunMeta run={older} />
                  </th>
                  <th style={cell}>
                    {t("newer")} <RunMeta run={newer} />
                  </th>
                  <th style={cell}>{t("delta")}</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map(({ key, label }) => (
                  <tr key={key} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={cell}>{tm(label)}</td>
                    <td style={cell}>{fmtPct(older.metrics[key])}</td>
                    <td style={cell}>{fmtPct(newer.metrics[key])}</td>
                    <td style={cell}>{fmtDelta(delta(newer, older, key), t("noDelta"))}</td>
                  </tr>
                ))}
                <tr style={{ borderTop: "1px solid var(--border)" }}>
                  <td style={cell}>{tm("tracesPassed")}</td>
                  <td style={cell}>{older.passed}/{older.total}</td>
                  <td style={cell}>{newer.passed}/{newer.total}</td>
                  <td style={cell}>{t("noDelta")}</td>
                </tr>
                <tr style={{ borderTop: "1px solid var(--border)" }}>
                  <td style={cell}>{t("cost")}</td>
                  <td style={cell}>{fmtCost(older.cost_usd)}</td>
                  <td style={cell}>{fmtCost(newer.cost_usd)}</td>
                  <td style={cell}>
                    {older.cost_usd != null && newer.cost_usd != null
                      ? fmtCost(newer.cost_usd - older.cost_usd)
                      : t("noDelta")}
                  </td>
                </tr>
              </tbody>
            </table>
            <PromptDiff older={older} newer={newer} />
            <ConfigChanges older={older} newer={newer} />
          </>
        )}
      </div>
    </Modal>
  );
}

const alertStyle = {
  border: "2px solid var(--crit)",
  borderRadius: 8,
  padding: "10px 12px",
  fontWeight: 600,
} as const;

function orderRuns(a: EvalSuiteRun, b: EvalSuiteRun): [EvalSuiteRun, EvalSuiteRun] {
  return a.started_at <= b.started_at ? [a, b] : [b, a];
}

function PromptDiff({ older, newer }: { older: EvalSuiteRun; newer: EvalSuiteRun }) {
  const t = useTranslations("eval.compare");
  const oldP = older.agent_config?.system_prompt ?? "";
  const newP = newer.agent_config?.system_prompt ?? "";
  return (
    <section>
      <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>{t("promptDiff")}</div>
      {oldP === newP ? (
        <div>{t("promptUnchanged")}</div>
      ) : (
        <pre style={{ margin: 0, fontSize: 12, overflow: "auto", border: "1px solid var(--border)", borderRadius: 6 }}>
          {diffLines(oldP, newP).map((l, i) => (
            <div
              key={i}
              style={{
                padding: "0 8px",
                background: l.kind === "add" ? "rgba(46,160,67,.18)" : l.kind === "del" ? "rgba(248,81,73,.18)" : undefined,
              }}
            >
              {MARK[l.kind]} {l.text}
            </div>
          ))}
        </pre>
      )}
    </section>
  );
}

function ConfigChanges({ older, newer }: { older: EvalSuiteRun; newer: EvalSuiteRun }) {
  const t = useTranslations("eval.compare");
  const o = older.agent_config;
  const n = newer.agent_config;
  const lines: string[] = [];
  if (!o || !n) return null;
  if (o.model !== n.model) lines.push(t("modelChanged", { from: o.model, to: n.model }));
  if (o.strategy !== n.strategy) lines.push(t("strategyChanged", { from: o.strategy, to: n.strategy }));
  const oldSkills = new Map(o.skills.map((s) => [s.name, s.content_hash]));
  const newSkills = new Map(n.skills.map((s) => [s.name, s.content_hash]));
  for (const [name, hash] of newSkills) {
    if (!oldSkills.has(name)) lines.push(t("skillAdded", { name }));
    else if (oldSkills.get(name) !== hash) lines.push(t("skillChanged", { name }));
  }
  for (const name of oldSkills.keys()) if (!newSkills.has(name)) lines.push(t("skillRemoved", { name }));
  return (
    <section>
      <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>{t("configChanges")}</div>
      {lines.length === 0 ? (
        <div>{t("noConfigChanges")}</div>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
