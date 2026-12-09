"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEvalAgents, useRecentEvalRuns } from "../../../lib/hooks/evals";
import { fmtPct, promptVersionLabel } from "../../../components/eval";
import { RunsTable, fmtDate } from "./RunsTable";
import { RunDetailModal } from "./RunDetailModal";

/** Eval Dashboard: agents with eval cases + the 20 latest runs (AC-46). */
export function EvalDashboard() {
  const t = useTranslations("eval.dashboard");
  const agents = useEvalAgents();
  const recent = useRecentEvalRuns(20);
  const [openRun, setOpenRun] = useState<string | null>(null);

  if (agents.isLoading || recent.isLoading) return <div role="status" style={{ padding: 24 }}>{t("loading")}</div>;
  if (agents.isError || recent.isError) return <div role="alert" style={{ padding: 24 }}>{t("loadError")}</div>;

  return (
    <div style={{ padding: 24, display: "grid", gap: 24 }}>
      <h1 style={{ margin: 0, fontSize: 20 }}>{t("defaultTitle")}</h1>
      <section>
        <h2 style={{ fontSize: 14 }}>{t("agentsHeading")}</h2>
        {agents.data?.length === 0 && <p>{t("noAgents")}</p>}
        <div style={{ display: "grid", gap: 10 }}>
          {agents.data?.map((a) => {
            const l = a.latest_run;
            return (
              <div key={a.agent_id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12 }}>
                <div style={{ display: "flex", gap: 12, alignItems: "baseline" }}>
                  <strong>{a.name}</strong>
                  <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{a.model}</span>
                  <Link href={`/eval/${a.agent_id}`} style={{ marginLeft: "auto" }} aria-label={`${t("viewAgent")} ${a.name}`}>
                    {t("viewAgent")}
                  </Link>
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {t("casesSummary", { count: a.cases_total, runs: a.runs_total })}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>
                  {l ? (
                    <>
                      {t("latestRun")}: {promptVersionLabel(l.agent_config.agent_version, l.agent_config.prompt_version)} ·{" "}
                      {fmtDate(l.started_at)} · {l.passed}/{l.total} · {t("table.recall")} {fmtPct(l.metrics.recall)} ·{" "}
                      {t("table.precision")} {fmtPct(l.metrics.precision)} · {t("table.citation")}{" "}
                      {fmtPct(l.metrics.citation_accuracy)}
                    </>
                  ) : (
                    t("neverRun")
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section>
        <h2 style={{ fontSize: 14 }}>{t("recentRunsAll")}</h2>
        {recent.data?.length ? (
          <RunsTable runs={recent.data} showAgent onOpen={setOpenRun} />
        ) : (
          <p>{t("noRuns")}</p>
        )}
      </section>
      {openRun && <RunDetailModal runId={openRun} onClose={() => setOpenRun(null)} />}
    </div>
  );
}
