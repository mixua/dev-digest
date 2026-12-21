"use client";

import { useTranslations } from "next-intl";
import { CircularScore, Icon, MonoLink, SeverityBadge, type Severity } from "@devdigest/ui";
import type { MultiAgentColumn } from "@devdigest/shared";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "@/app/repos/[repoId]/pulls/[number]/_components/FindingCard/constants";
import { formatCost } from "@/lib/cost";
import { formatDurationMs } from "../../_lib/format";
import { AgentStatusNote } from "./AgentStatusNote";

export function ColumnsView({
  columns,
  liveLine,
  onOpenFinding,
  onTrace,
}: {
  columns: MultiAgentColumn[];
  liveLine: (runId: string) => string | undefined;
  onOpenFinding: (runId: string, findingId: string) => void;
  onTrace: (col: MultiAgentColumn) => void;
}) {
  const t = useTranslations("multiAgentReview");
  const n = Math.min(columns.length, 4);
  return (
    <div style={{ padding: "20px 28px 0" }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: 12 }}>
        {columns.map((col) => {
          const running = col.status === "running";
          const ended = col.status === "failed" || col.status === "cancelled";
          return (
            <section
              key={col.run_id}
              aria-label={col.agent_name}
              style={{ border: "1px solid var(--border)", borderRadius: 9, background: "var(--bg-elevated)", display: "flex", flexDirection: "column", overflow: "hidden" }}
            >
              <div style={{ padding: 12, borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 9 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {col.agent_name || t("common.unknownAgent")}
                  </div>
                  <div className="mono tnum" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                    {running
                      ? t("columns.running")
                      : t("columns.meta", { duration: formatDurationMs(col.duration_ms, t("common.na")), cost: formatCost(col.cost_usd) })}
                  </div>
                  {running && liveLine(col.run_id) && (
                    <div className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {liveLine(col.run_id)}
                    </div>
                  )}
                </div>
                {col.score != null && !running && !ended && <CircularScore score={col.score} size={32} stroke={3.5} />}
              </div>
              <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
                {ended ? (
                  <AgentStatusNote col={col} />
                ) : col.status === "done" && col.findings.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{t("columns.noFindings")}</div>
                ) : (
                  col.findings.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onOpenFinding(col.run_id, f.id)}
                      style={{
                        textAlign: "left", cursor: "pointer", padding: "8px 10px", borderRadius: 6, background: "var(--bg-surface)",
                        borderStyle: "solid", borderWidth: 0, borderLeftWidth: 2, borderLeftColor: SEV_COLOR[f.severity] ?? SEV_COLOR_FALLBACK,
                        color: "var(--text-primary)",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                        <SeverityBadge severity={f.severity as Severity} compact />
                        <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.3 }}>{f.title}</span>
                      </div>
                      <div className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 4, wordBreak: "break-all" }}>
                        {f.file}:{f.start_line}
                      </div>
                    </button>
                  ))
                )}
              </div>
              <div style={{ padding: "9px 12px", borderTop: "1px solid var(--border)", background: "var(--bg-surface)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <MonoLink onClick={() => onTrace(col)}>{t("results.viewTrace")}</MonoLink>
                {!ended && (
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {t("columns.findingsCount", { count: col.findings.length })}
                  </span>
                )}
                {ended && <Icon.AlertTriangle size={12} style={{ color: "var(--text-muted)" }} />}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
