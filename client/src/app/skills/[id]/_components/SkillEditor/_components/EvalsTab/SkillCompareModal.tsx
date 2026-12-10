"use client";

import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { fmtCost, fmtPct } from "@/components/eval";
import { diffLines } from "@/components/eval/prompt-diff";
import { ARM_METRICS, fmtPts } from "./skill-evals.utils";

const cell = { padding: "6px 8px", textAlign: "left", fontSize: 13 } as const;
const MARK = { same: " ", add: "+", del: "−" } as const;

/** Two skill runs, older → newer: both arms + Δ, skill body diff (plain text), baseline changes (AC-74). */
export function SkillCompareModal({ runs, onClose }: { runs: [EvalSuiteRun, EvalSuiteRun]; onClose: () => void }) {
  const t = useTranslations("eval.skillEvals");
  const tc = useTranslations("eval.skillEvals.compare");
  const tr = useTranslations("eval.compare");
  const [older, newer] = runs[0].started_at <= runs[1].started_at ? runs : [runs[1], runs[0]];
  const o = older.skill_config;
  const n = newer.skill_config;
  const oldBody = o?.skill.body ?? "";
  const newBody = n?.skill.body ?? "";
  const configLines: string[] = [];
  if (o && n) {
    if (o.baseline_prompt_hash !== n.baseline_prompt_hash) configLines.push(tc("baselinePromptChanged"));
    if (o.model !== n.model) configLines.push(tc("modelChanged", { from: o.model, to: n.model }));
  }

  return (
    <Modal width={920} title={tc("title")} onClose={onClose}>
      <div style={{ padding: "12px 24px", display: "grid", gap: 14 }}>
        {older.dataset_version !== newer.dataset_version && (
          <div role="alert" style={{ border: "2px solid var(--crit)", borderRadius: 8, padding: "10px 12px", fontWeight: 600 }}>
            {tc("datasetWarning")}
          </div>
        )}
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ color: "var(--text-muted)", fontSize: 11 }}>
              <th style={cell}>{tr("metric")}</th>
              {[tr("older"), tr("newer")].map((w) =>
                [t("arms.control"), t("arms.treatment"), t("arms.delta")].map((a) => (
                  <th key={`${w}${a}`} style={cell}>
                    {w} · {a}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {ARM_METRICS.map(({ key, label }) => (
              <tr key={key} style={{ borderTop: "1px solid var(--border)" }}>
                <td style={cell}>{t(`metric.${label}`)}</td>
                {[older, newer].map((r) => (
                  <ArmCells key={r.id} run={r} k={key} />
                ))}
              </tr>
            ))}
            <tr style={{ borderTop: "1px solid var(--border)" }}>
              <td style={cell}>{t("cost")}</td>
              {[older, newer].map((r) => (
                <td key={r.id} colSpan={3} style={cell}>
                  {fmtCost(r.arms?.control.cost_usd)} / {fmtCost(r.arms?.treatment.cost_usd)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <section>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>{tc("bodyDiff")}</div>
          {oldBody === newBody ? (
            <div>{tc("bodyUnchanged")}</div>
          ) : (
            <pre style={{ margin: 0, fontSize: 12, overflow: "auto", border: "1px solid var(--border)", borderRadius: 6 }}>
              {diffLines(oldBody, newBody).map((l, i) => (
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
        <section>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 4 }}>{tc("configChanges")}</div>
          {configLines.length === 0 ? (
            <div>{tc("noConfigChanges")}</div>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {configLines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}

function ArmCells({ run, k }: { run: EvalSuiteRun; k: (typeof ARM_METRICS)[number]["key"] }) {
  const a = run.arms;
  return (
    <>
      <td style={cell}>{fmtPct(a?.control.metrics[k])}</td>
      <td style={cell}>{fmtPct(a?.treatment.metrics[k])}</td>
      <td style={cell}>{fmtPts(a?.delta[k])}</td>
    </>
  );
}
