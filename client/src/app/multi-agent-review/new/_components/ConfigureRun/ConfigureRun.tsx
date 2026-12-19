/* ConfigureRun — pick a PR + agents, then start a multi-agent review. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon, SelectInput } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { usePulls } from "@/lib/hooks/core";
import { useMultiAgentEstimates, useStartMultiAgentRun } from "@/lib/hooks/multiAgentReview";
import { useActiveRepo } from "@/lib/repo-context";
import { formatEstimate, formatTotalLine } from "../../../_lib/format";
import { s } from "./styles";

export function ConfigureRun() {
  const t = useTranslations("multiAgentReview");
  const router = useRouter();
  const params = useSearchParams();
  const { repoId: activeRepoId } = useActiveRepo();
  const repoId = params.get("repoId") ?? activeRepoId;
  const [prId, setPrId] = React.useState(params.get("prId") ?? "");
  // null = "all enabled agents selected" (every open starts fully selected)
  const [picked, setPicked] = React.useState<string[] | null>(null);

  const { data: pulls, isLoading: pullsLoading } = usePulls(repoId);
  const { data: agents } = useAgents();
  const { data: estimates } = useMultiAgentEstimates();
  const start = useStartMultiAgentRun();

  const prs = (pulls ?? []).filter((p) => p.id);
  const enabled = (agents ?? []).filter((a) => a.enabled);
  const selected = picked ?? enabled.map((a) => a.id);
  const allOn = enabled.length > 0 && selected.length === enabled.length;
  const hasPr = prs.some((p) => p.id === prId);
  const estOf = (id: string) => estimates?.find((e) => e.agent_id === id);

  const toggle = (id: string, on: boolean) =>
    setPicked(on ? [...selected, id] : selected.filter((x) => x !== id));
  const run = () =>
    start.mutate(
      { prId, agentIds: selected },
      { onSuccess: (res) => router.push(`/multi-agent-review/${res.id}`) },
    );

  const prOptions = [
    { value: "", label: pullsLoading ? t("configure.loading") : prs.length ? t("configure.selectPr") : t("configure.noPrs") },
    ...prs.map((p) => ({ value: p.id as string, label: `#${p.number} · ${p.title}` })),
  ];

  return (
    <div style={s.root}>
      <h1 style={s.h1}>{t("configure.title")}</h1>
      <p style={s.subtitle}>{t("configure.subtitle")}</p>

      <div style={s.stepHead}>
        <span style={{ ...s.badge, background: "var(--accent-bg)", color: "var(--accent-text)" }}>1</span>
        <span style={s.stepTitle}>{t("configure.step1")}</span>
      </div>
      <div style={s.body}>
        <SelectInput value={hasPr ? prId : ""} onChange={setPrId} options={prOptions} mono={false} />
      </div>

      <div style={s.stepHead}>
        <span
          style={{
            ...s.badge,
            background: hasPr ? "var(--accent-bg)" : "var(--bg-hover)",
            color: hasPr ? "var(--accent-text)" : "var(--text-muted)",
          }}
        >
          2
        </span>
        <span style={{ ...s.stepTitle, color: hasPr ? "var(--text-primary)" : "var(--text-muted)" }}>
          {t("configure.step2")}
        </span>
        {hasPr && enabled.length > 0 && (
          <button
            type="button"
            style={s.selectAll}
            onClick={() => setPicked(allOn ? [] : enabled.map((a) => a.id))}
          >
            {t("configure.selectAll")}
          </button>
        )}
      </div>

      {enabled.length === 0 ? (
        <div style={s.empty}>
          <div style={s.emptyTitle}>{t("configure.noAgentsTitle")}</div>
          <p style={s.emptyBody}>{t("configure.noAgentsBody")}</p>
          <Link href="/agents" style={{ fontSize: 13, color: "var(--accent-text)" }}>
            {t("configure.goToAgents")}
          </Link>
        </div>
      ) : !hasPr ? (
        <div style={s.empty}>
          <Icon.GitPullRequest size={21} style={{ color: "var(--text-muted)" }} />
          <div style={s.emptyTitle}>{t("configure.pickPrFirstTitle")}</div>
          <p style={s.emptyBody}>{t("configure.pickPrFirstBody")}</p>
        </div>
      ) : (
        <div style={s.list}>
          {enabled.map((a) => {
            const on = selected.includes(a.id);
            return (
              <div
                key={a.id}
                style={{
                  ...s.card,
                  border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`,
                  background: on ? "var(--accent-bg)" : "var(--bg-elevated)",
                }}
              >
                <Checkbox checked={on} onChange={(v) => toggle(a.id, v)} label={<span style={s.cardName}>{a.name}</span>} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={s.cardDesc}>{a.description}</div>
                </div>
                <span className="mono" style={s.cardEst}>
                  {formatEstimate(estOf(a.id), t)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div style={s.runBar}>
        <Button
          kind="primary"
          icon="Users"
          loading={start.isPending}
          disabled={!hasPr || selected.length === 0 || start.isPending}
          onClick={run}
        >
          {start.isPending ? t("configure.starting") : t("configure.run", { count: selected.length })}
        </Button>
        {hasPr && selected.length > 0 && (
          <span className="mono" style={s.total}>
            {formatTotalLine(selected.map(estOf), t)}
          </span>
        )}
      </div>
      {start.isError && <div style={s.error}>{(start.error as Error).message}</div>}
    </div>
  );
}
