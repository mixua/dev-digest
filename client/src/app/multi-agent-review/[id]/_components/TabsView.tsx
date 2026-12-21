"use client";

import { useTranslations } from "next-intl";
import { Button, CircularScore, Markdown, MonoLink, Tabs } from "@devdigest/ui";
import type { FindingActionKind, MultiAgentColumn } from "@devdigest/shared";
import { FindingCard } from "@/app/repos/[repoId]/pulls/[number]/_components/FindingCard";
import { formatCost } from "@/lib/cost";
import { formatDurationMs } from "../../_lib/format";
import { AgentStatusNote } from "./AgentStatusNote";

export function TabsView({
  columns,
  selectedRunId,
  onSelect,
  expandedFindingId,
  liveLine,
  onTrace,
  onAction,
  pending,
  repoFullName,
  headSha,
  prId,
}: {
  columns: MultiAgentColumn[];
  selectedRunId: string;
  onSelect: (runId: string) => void;
  expandedFindingId: string | null;
  liveLine: (runId: string) => string | undefined;
  onTrace: (col: MultiAgentColumn) => void;
  onAction: (findingId: string, action: FindingActionKind) => void;
  pending: boolean;
  repoFullName: string;
  headSha: string | null;
  prId: string;
}) {
  const t = useTranslations("multiAgentReview");
  const col = columns.find((c) => c.run_id === selectedRunId) ?? columns[0]!;
  const running = col.status === "running";
  const ended = col.status === "failed" || col.status === "cancelled";
  const tabs = columns.map((c) => ({
    key: c.run_id,
    label: c.score != null && c.status === "done"
      ? t("tabs.tabLabel", { agent: c.agent_name, score: c.score })
      : c.agent_name,
  }));

  return (
    <div>
      <Tabs tabs={tabs} value={col.run_id} onChange={onSelect} />
      <div style={{ padding: "20px 28px 0", maxWidth: 760 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px", borderRadius: 9, border: "1px solid var(--border)", background: "var(--bg-elevated)", marginBottom: 18 }}>
          {col.score != null && !running && !ended && <CircularScore score={col.score} size={44} />}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{col.agent_name || t("common.unknownAgent")}</div>
            <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4, lineHeight: 1.5 }}>
              {running ? (
                <>
                  <div>{t("columns.running")}</div>
                  {liveLine(col.run_id) && <div className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{liveLine(col.run_id)}</div>}
                </>
              ) : ended ? (
                <AgentStatusNote col={col} />
              ) : (
                <Markdown>{col.summary}</Markdown>
              )}
            </div>
          </div>
          <div style={{ textAlign: "right", display: "flex", flexDirection: "column", gap: 4 }}>
            <MonoLink onClick={() => onTrace(col)}>{t("results.viewTrace")}</MonoLink>
            <span className="mono tnum" style={{ fontSize: 11, color: "var(--text-muted)" }}>
              {t("tabs.summaryDuration")} {formatDurationMs(col.duration_ms, t("common.na"))}
            </span>
            <span className="mono tnum" style={{ fontSize: 11, color: "var(--text-muted)" }}>
              {t("tabs.summaryCost")} {formatCost(col.cost_usd)}
            </span>
          </div>
        </div>
        {!ended && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {col.status === "done" && col.findings.length === 0 && (
              <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("columns.noFindings")}</div>
            )}
            {col.findings.map((f) => (
              <FindingCard
                key={f.id}
                f={f}
                focused={f.id === expandedFindingId}
                defaultExpanded={f.id === expandedFindingId}
                onAction={(action) => onAction(f.id, action)}
                pending={pending}
                repoFullName={repoFullName}
                headSha={headSha}
                prId={prId}
                extraActions={
                  <span title={t("tabs.learnTooltip")}>
                    <Button kind="ghost" size="sm" disabled>
                      {t("tabs.learn")}
                    </Button>
                  </span>
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
