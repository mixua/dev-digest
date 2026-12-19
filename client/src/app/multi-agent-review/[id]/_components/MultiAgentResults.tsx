"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { FindingActionKind, MultiAgentColumn } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useRunEvents } from "@/lib/hooks/reviews";
import { useMultiAgentFindingAction, useMultiAgentRun } from "@/lib/hooks/multiAgentReview";
import RunTraceDrawer from "@/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer";
import { formatCost } from "@/lib/cost";
import { formatDurationMs } from "../../_lib/format";
import { ColumnsView } from "./ColumnsView";
import { TabsView } from "./TabsView";
import { DisagreeBlock } from "./DisagreeBlock";

type Mode = "columns" | "tabs";

export function MultiAgentResults({ id }: { id: string }) {
  const t = useTranslations("multiAgentReview");
  const router = useRouter();
  const { data, error, isLoading, refetch } = useMultiAgentRun(id);
  const action = useMultiAgentFindingAction(id);
  const [mode, setMode] = React.useState<Mode>("columns");
  const [selectedRunId, setSelectedRunId] = React.useState<string | null>(null);
  const [expandedFindingId, setExpandedFindingId] = React.useState<string | null>(null);
  const [traceRunId, setTraceRunId] = React.useState<string | null>(null);

  const columns = data?.columns ?? [];
  const runningIds = columns.filter((c) => c.status === "running").map((c) => c.run_id);
  const { events, running } = useRunEvents(runningIds);

  // Refetch once the live streams close.
  const wasRunning = React.useRef(false);
  React.useEffect(() => {
    if (wasRunning.current && !running) refetch();
    wasRunning.current = running;
  }, [running, refetch]);

  const liveLine = (runId: string) => {
    for (let i = events.length - 1; i >= 0; i--) if (events[i]!.runId === runId) return events[i]!.msg;
    return undefined;
  };

  if (isLoading) return <div style={{ padding: 28 }}><Skeleton height={120} /></div>;

  if (error instanceof ApiError && error.status === 404) {
    return (
      <EmptyState
        icon="Cpu"
        title={t("results.notFound")}
        body={t("results.notFoundBody")}
        cta={t("results.toConfigure")}
        onCta={() => router.push("/multi-agent-review/new")}
      />
    );
  }
  if (error || !data) return <div style={{ padding: 28 }}><ErrorState body={error?.message} onRetry={() => refetch()} /></div>;

  const newHref = `/multi-agent-review/new?prId=${encodeURIComponent(data.pr_id)}&repoId=${encodeURIComponent(data.repo_id)}`;
  const startNew = (
    <Link href={newHref} style={{ textDecoration: "none" }}>
      <Button kind="secondary" icon="Plus">{t("results.startNew")}</Button>
    </Link>
  );

  if (columns.length === 0) {
    return (
      <div>
        <div style={{ padding: "18px 28px" }}>{startNew}</div>
        <EmptyState icon="Cpu" title={t("results.noRunsLeft")} />
      </div>
    );
  }

  const selected = columns.find((c) => c.run_id === selectedRunId) ?? columns[0]!;
  const traceCol = columns.find((c) => c.run_id === traceRunId);
  const modes: Mode[] = ["columns", "tabs"];

  return (
    <div>
      <div style={{ padding: "18px 28px 4px", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        {startNew}
        <h1 style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em", margin: 0 }}>{t("results.title")}</h1>
        <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>{t("results.selectedAgents", { count: data.agent_count })}</span>
        <div role="group" aria-label={t("results.mode.label")} style={{ marginLeft: "auto", display: "flex", gap: 2, background: "var(--bg-surface)", border: "1px solid var(--border)", borderRadius: 7, padding: 2 }}>
          {modes.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={mode === k}
              onClick={() => setMode(k)}
              style={{ padding: "4px 12px", fontSize: 11.5, fontWeight: 600, borderRadius: 5, border: "none", cursor: "pointer", background: mode === k ? "var(--bg-elevated)" : "transparent", color: mode === k ? "var(--text-primary)" : "var(--text-muted)" }}
            >
              {t(`results.mode.${k}`)}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 28px 14px", borderBottom: "1px solid var(--border)", fontSize: 12.5, color: "var(--text-secondary)", flexWrap: "wrap" }}>
        <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>{t("results.prLabel", { number: data.pr_number, title: data.pr_title })}</span>
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon.Cpu size={14} style={{ color: "var(--accent)" }} />
          {t("results.summary", { count: data.agent_count, duration: formatDurationMs(data.total_duration_ms, t("common.na")), cost: formatCost(data.total_cost_usd) })}
        </span>
      </div>

      {mode === "columns" ? (
        <ColumnsView
          columns={columns}
          liveLine={liveLine}
          onTrace={(c: MultiAgentColumn) => setTraceRunId(c.run_id)}
          onOpenFinding={(runId, findingId) => {
            setSelectedRunId(runId);
            setExpandedFindingId(findingId);
            setMode("tabs");
          }}
        />
      ) : (
        <TabsView
          columns={columns}
          selectedRunId={selected.run_id}
          onSelect={(runId) => { setSelectedRunId(runId); setExpandedFindingId(null); }}
          expandedFindingId={expandedFindingId}
          liveLine={liveLine}
          onTrace={(c: MultiAgentColumn) => setTraceRunId(c.run_id)}
          onAction={(findingId, a: FindingActionKind) => action.mutate({ findingId, action: a, prId: data.pr_id })}
          pending={action.isPending}
          repoFullName={data.repo_full_name}
          headSha={data.head_sha}
          prId={data.pr_id}
        />
      )}

      <DisagreeBlock groups={data.groups} />

      {traceCol && (
        <RunTraceDrawer
          runId={traceCol.run_id}
          agentName={traceCol.agent_name}
          prNumber={data.pr_number}
          findings={traceCol.findings}
          running={traceCol.status === "running"}
          onClose={() => setTraceRunId(null)}
        />
      )}
    </div>
  );
}
