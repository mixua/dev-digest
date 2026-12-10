"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalSuiteRun } from "@devdigest/shared";
import { CallCountHint, MetricCards, callCount, delta, datasetChanged, fullSuiteRuns, previousComparable, type MetricKey } from "../../../components/eval";
import { ApiError } from "../../../lib/api";
import { useEvalAgents, useEvalRuns, useStartEvalRun } from "../../../lib/hooks/evals";
import { RunsTable } from "./RunsTable";
import { RunDetailModal } from "./RunDetailModal";
import { CompareModal } from "./CompareModal";

const REGRESSION: { key: MetricKey; label: string }[] = [
  { key: "recall", label: "recallShort" },
  { key: "precision", label: "precisionShort" },
  { key: "citation_accuracy", label: "citationShort" },
];

const STARTUP_ERRORS = ["no_confirmed_cases", "eval_run_in_progress", "provider_not_configured", "agent_not_found"];

/** One agent's eval view: metrics + deltas, regression banner, run + compare (AC-44/47). */
export function AgentEvalView({ agentId }: { agentId: string }) {
  const t = useTranslations("eval.dashboard");
  const tr = useTranslations("eval.run");
  const tm = useTranslations("eval.metrics");
  const runsQ = useEvalRuns(agentId);
  const agent = useEvalAgents().data?.find((a) => a.agent_id === agentId);
  const start = useStartEvalRun(agentId);
  const [selected, setSelected] = useState<string[]>([]);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);

  const runs = runsQ.data ?? [];
  const running = runs.some((r) => r.status === "running");
  const latest: EvalSuiteRun | undefined = fullSuiteRuns(runs).find((r) => r.status === "completed" || r.status === "partial");
  const baseline = latest ? previousComparable(runs, latest) : null;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const code = start.error instanceof ApiError ? start.error.code : undefined;
  const errKey = code && STARTUP_ERRORS.includes(code) ? code : "generic";

  if (runsQ.isLoading) return <div role="status" style={{ padding: 24 }}>{t("loading")}</div>;
  if (runsQ.isError) return <div role="alert" style={{ padding: 24 }}>{t("loadError")}</div>;

  return (
    <div style={{ padding: 24, display: "grid", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 20 }}>{agent?.name ?? latest?.agent_name ?? t("defaultTitle")}</h1>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <CallCountHint count={callCount("run_all", agent?.confirmed_total ?? 0)} />
          <Button
            kind="primary"
            disabled={start.isPending || running}
            aria-busy={start.isPending || running}
            onClick={() => start.mutate()}
          >
            {start.isPending || running ? tr("running") : tr("runEval")}
          </Button>
        </div>
      </div>
      {start.isError && <div role="alert">{tr(`startError.${errKey}`)}</div>}
      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
        {t("agentRuns", { runs: runs.length, cases: agent?.confirmed_total ?? 0 })}
      </div>
      {latest && baseline && (
        <>
          {REGRESSION.map(({ key, label }) => {
            const d = delta(latest, baseline, key);
            return d != null && d < 0 && latest.agent_config && baseline.agent_config ? (
              <div key={key} role="alert" style={{ border: "1px solid var(--crit)", borderRadius: 8, padding: 8 }}>
                {t("regression", {
                  metric: tm(label),
                  points: -d,
                  to: `v${latest.agent_config?.agent_version}`,
                  from: `v${baseline.agent_config?.agent_version}`,
                })}
              </div>
            ) : null;
          })}
        </>
      )}
      {latest ? (
        <MetricCards run={latest} baseline={baseline} datasetChanged={datasetChanged(runs, latest)} />
      ) : (
        <div>{tr("noRunsYet")}</div>
      )}
      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h2 style={{ fontSize: 14, margin: 0 }}>{t("recentRunsAgent")}</h2>
          <Button disabled={selected.length !== 2} onClick={() => setComparing(true)}>
            {tr("compare")}
          </Button>
          {selected.length !== 2 && (
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{tr("compareHint")}</span>
          )}
        </div>
        {runs.length > 0 && <RunsTable runs={runs} selected={selected} onToggle={toggle} onOpen={setOpenRun} />}
      </section>
      {openRun && <RunDetailModal runId={openRun} onClose={() => setOpenRun(null)} />}
      {comparing && selected.length === 2 && (
        <CompareModal runIds={[selected[0]!, selected[1]!]} onClose={() => setComparing(false)} />
      )}
    </div>
  );
}
