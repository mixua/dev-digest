/* AgentPicker — "Run Review" popover: pick enabled agents, start a multi-agent run. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { useMultiAgentEstimates, useStartMultiAgentRun } from "@/lib/hooks/multiAgentReview";
import { formatDurationMs } from "@/app/multi-agent-review/_lib/format";
import { s } from "./styles";

export function AgentPicker({ prId, warnMerged = false }: { prId: string; warnMerged?: boolean }) {
  const t = useTranslations("multiAgentReview.picker");
  const tc = useTranslations("multiAgentReview.common");
  const tp = useTranslations("prReview");
  const router = useRouter();
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  // null = "all enabled agents checked" (reset on every open)
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const { data: agents } = useAgents();
  const { data: estimates } = useMultiAgentEstimates();
  const start = useStartMultiAgentRun();

  const enabled = (agents ?? []).filter((a) => a.enabled);
  const checked = picked ?? enabled.map((a) => a.id);
  // AC-1: "~Ns", or "n/a" without history
  const estimateOf = (id: string) => {
    const ms = estimates?.find((e) => e.agent_id === id)?.avg_duration_ms;
    return ms == null ? tc("na") : t("estimate", { time: formatDurationMs(ms, tc("na")) });
  };

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (id: string, on: boolean) =>
    setPicked(on ? [...checked, id] : checked.filter((x) => x !== id));

  const run = () =>
    start.mutate(
      { prId, agentIds: checked },
      { onSuccess: (res) => router.push(`/multi-agent-review/${res.id}`) },
    );

  return (
    <div ref={rootRef} style={s.root}>
      <span title={warnMerged ? tp("runReview.mergedTooltip") : undefined} style={warnMerged ? { opacity: 0.6 } : undefined}>
        <Button
          kind="primary"
          size="sm"
          icon="Sparkles"
          iconRight="ChevronDown"
          onClick={() => {
            setPicked(null);
            setOpen((o) => !o);
          }}
        >
          {t("trigger")}
        </Button>
      </span>
      {open && (
        <div role="dialog" aria-label={t("title")} style={s.panel}>
          <div style={s.header}>
            <span style={s.title}>{t("title")}</span>
            {enabled.length > 0 && (
              <button type="button" style={s.clear} onClick={() => setPicked([])}>
                {t("clear")}
              </button>
            )}
          </div>
          {warnMerged && (
            <div style={s.warn}>
              <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
              <span>{tp("runReview.mergedWarning")}</span>
            </div>
          )}
          {enabled.length === 0 ? (
            <div style={s.empty}>{t("noEnabled")}</div>
          ) : (
            <>
              <div style={s.list}>
                {enabled.map((a) => (
                  <div key={a.id} style={s.row}>
                    <Checkbox
                      checked={checked.includes(a.id)}
                      onChange={(v) => toggle(a.id, v)}
                      label={a.name}
                    />
                    <span className="mono" style={s.estimate}>
                      {estimateOf(a.id)}
                    </span>
                  </div>
                ))}
              </div>
              <div style={s.runBar}>
                <Button
                  kind="primary"
                  icon="Users"
                  disabled={checked.length === 0 || start.isPending}
                  onClick={run}
                >
                  {t("run", { count: checked.length })}
                </Button>
              </div>
              {start.isError && <div style={s.error}>{(start.error as Error).message}</div>}
            </>
          )}
          <button type="button" style={s.link} onClick={() => router.push("/agents")}>
            <Icon.Settings size={13} />
            {t("configureAgents")}
          </button>
        </div>
      )}
    </div>
  );
}
