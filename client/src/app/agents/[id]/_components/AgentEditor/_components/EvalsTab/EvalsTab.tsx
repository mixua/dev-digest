"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { EvalCaseRecord } from "@devdigest/shared";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  CallCountHint,
  CaseEditorModal,
  MetricCards,
  RunMeta,
  callCount,
  datasetChanged,
  fullSuiteRuns,
  previousComparable,
} from "@/components/eval";
import {
  useAgentDryRun,
  useCreateManualCase,
  useDeleteEvalCase,
  useEvalCases,
  useEvalRuns,
  useStartEvalRun,
  useUpdateEvalCase,
} from "../../../../../../../lib/hooks/evals";
import { ApiError } from "../../../../../../../lib/api";
import { CaseRow } from "./CaseRow";
import { EvalCaseModal } from "./EvalCaseModal";
import { passingCounts } from "./helpers";

const START_ERRORS = [
  "no_confirmed_cases",
  "eval_run_in_progress",
  "provider_not_configured",
  "agent_not_found",
];

export function EvalsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("eval");
  const { data: cases, isLoading } = useEvalCases(agentId);
  const { data: runs } = useEvalRuns(agentId);
  const start = useStartEvalRun(agentId);
  const update = useUpdateEvalCase();
  const del = useDeleteEvalCase();
  const dryRun = useAgentDryRun(agentId);
  const createManual = useCreateManualCase({ kind: "agent", id: agentId });
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<EvalCaseRecord | null>(null);
  const [deleting, setDeleting] = React.useState<EvalCaseRecord | null>(null);

  const latest = fullSuiteRuns(runs ?? []).find((r) => r.status === "completed" || r.status === "partial") ?? null;
  const running = start.isPending || !!runs?.some((r) => r.status === "running");
  const { passing, total } = passingCounts(cases ?? []);
  const startCode = start.error instanceof ApiError ? start.error.code : undefined;
  const startError = start.isError
    ? t(`run.startError.${START_ERRORS.includes(startCode ?? "") ? startCode : "generic"}`)
    : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700 }}>{t("run.metricsTitle")}</h2>
          <Link href={`/eval/${agentId}`} style={{ fontSize: 13, color: "var(--accent)" }}>
            {t("run.viewDashboard")}
          </Link>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            <CallCountHint count={callCount("run_all", total)} />
            <Button kind="primary" size="sm" disabled={running} aria-busy={running} onClick={() => start.mutate()}>
              {running ? t("run.running") : t("run.runAll")}
            </Button>
          </div>
        </div>
        {startError && (
          <div role="alert" style={{ color: "var(--crit)", fontSize: 12, marginBottom: 8 }}>
            {startError}
          </div>
        )}
        {latest && runs ? (
          <>
            <MetricCards
              run={latest}
              baseline={previousComparable(runs, latest)}
              datasetChanged={datasetChanged(runs, latest)}
            />
            <div style={{ marginTop: 6 }}>
              <RunMeta run={latest} />
            </div>
          </>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{t("run.noRunsYet")}</div>
        )}
      </section>

      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700 }}>{t("evalsTab.casesHeading")}</h2>
          <Badge mono>{t("cases.badge", { passing, total })}</Badge>
          <div style={{ marginLeft: "auto" }}>
            <Button kind="secondary" size="sm" onClick={() => setCreating(true)}>
              {t("evalsTab.newEvalCase")}
            </Button>
          </div>
        </div>
        {isLoading ? (
          <div style={{ color: "var(--text-muted)" }}>{t("evalsTab.loadingCases")}</div>
        ) : !cases?.length ? (
          <div style={{ color: "var(--text-muted)", marginTop: 8 }}>{t("evalsTab.emptyCases")}</div>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
            {cases.map((c) => (
              <CaseRow
                key={c.id}
                c={c}
                busy={update.isPending}
                runBusy={running}
                onRun={() => start.mutate({ case_id: c.id })}
                onConfirm={() => update.mutate({ id: c.id, patch: { status: "confirmed" } })}
                onEdit={() => setEditing(c)}
                onDelete={() => setDeleting(c)}
              />
            ))}
          </ul>
        )}
      </section>

      {creating && (
        <CaseEditorModal
          owner={{ kind: "agent", id: agentId }}
          onClose={() => setCreating(false)}
          onDryRun={(body) => dryRun.mutateAsync(body)}
          onSave={(body) => createManual.mutateAsync(body)}
        />
      )}
      {editing && <EvalCaseModal c={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          danger
          title={t("cases.deleteTitle")}
          body={t("cases.deleteBody", { name: deleting.name })}
          confirmLabel={t("cases.deleteConfirm")}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            del.mutate(deleting.id);
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}
