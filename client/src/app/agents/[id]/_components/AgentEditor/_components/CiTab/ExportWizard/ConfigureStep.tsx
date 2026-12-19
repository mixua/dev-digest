"use client";
import { useTranslations } from "next-intl";
import type { CiFailOn, CiPostAs, CiTrigger } from "@devdigest/shared";
import { FAIL_ON, POST_AS, TRIGGERS } from "./constants";

const label: React.CSSProperties = { fontSize: 13, fontWeight: 600 };
const chip = (on: boolean): React.CSSProperties => ({
  padding: "6px 12px",
  borderRadius: 99,
  fontSize: 12.5,
  border: `1px solid ${on ? "var(--accent)" : "var(--border-strong)"}`,
  background: on ? "var(--accent)" : "var(--bg-elevated)",
  color: on ? "#fff" : "var(--text-primary)",
});

export function ConfigureStep({
  triggers,
  postAs,
  ciFailOn,
  locked,
  onChange,
}: {
  triggers: CiTrigger[];
  postAs: CiPostAs;
  ciFailOn: CiFailOn;
  locked: boolean;
  onChange: (p: { triggers?: CiTrigger[]; postAs?: CiPostAs; ciFailOn?: CiFailOn }) => void;
}) {
  const t = useTranslations("ci");
  const w = (k: string, v?: Record<string, string>) => t(`exportWizard.${k}`, v);
  const toggle = (v: CiTrigger) => onChange({ triggers: triggers.includes(v) ? triggers.filter((x) => x !== v) : [...triggers, v] });
  return (
    <div style={{ display: "grid", gap: 18 }}>
      {locked && (
        <div role="status" style={{ fontSize: 13, color: "var(--text-secondary)" }}>
          {w("workflowLocked")}
        </div>
      )}
      <div role="group" aria-labelledby="ci-trig" style={{ display: "grid", gap: 6 }}>
        <span id="ci-trig" style={label}>{w("triggerLabel")}</span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {TRIGGERS.map(({ value, key }) => (
            <button key={value} type="button" disabled={locked} aria-pressed={triggers.includes(value)} onClick={() => toggle(value)} style={{ ...chip(triggers.includes(value)), opacity: locked ? 0.5 : 1 }}>
              {w(`triggers.${key}`)}
            </button>
          ))}
        </div>
        {triggers.length === 0 && (
          <span role="alert" style={{ fontSize: 12.5, color: "var(--crit)" }}>{w("selectTrigger")}</span>
        )}
      </div>
      <div role="radiogroup" aria-labelledby="ci-post" style={{ display: "grid", gap: 6 }}>
        <span id="ci-post" style={label}>{w("postResultsLabel")}</span>
        {POST_AS.map(({ value, key }) => (
          <label key={value} style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 13 }}>
            <input type="radio" name="ci-post-as" disabled={locked} checked={postAs === value} onChange={() => onChange({ postAs: value })} />
            <span>
              {w(`postAsOptions.${key}.label`)}
              {key === "githubReview" && <em style={{ color: "var(--text-muted)" }}> · {w("postAsOptions.githubReview.badge")} — {w("postAsOptions.githubReview.desc")}</em>}
            </span>
          </label>
        ))}
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        <label htmlFor="ci-failon" style={label}>{w("failOnLabel")}</label>
        <select id="ci-failon" value={ciFailOn} onChange={(e) => onChange({ ciFailOn: e.target.value as CiFailOn })} style={{ padding: "8px 10px", borderRadius: 7, background: "var(--bg-elevated)", color: "var(--text-primary)", border: "1px solid var(--border-strong)", maxWidth: 220 }}>
          {FAIL_ON.map((v) => (
            <option key={v} value={v}>{t(`ciTab.failOnOptions.${v}`)}</option>
          ))}
        </select>
        <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{w("blockMergeHint")}</span>
      </div>
    </div>
  );
}
