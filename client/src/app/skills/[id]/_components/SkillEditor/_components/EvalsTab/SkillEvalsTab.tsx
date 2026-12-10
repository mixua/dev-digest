"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { EvalCaseRecord, EvalSuiteRun } from "@devdigest/shared";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CallCountHint, CaseEditorModal, RunMeta, callCount, fullSuiteRuns } from "@/components/eval";
import { EvalCaseModal } from "@/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/EvalCaseModal";
import { passingCounts } from "@/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/helpers";
import {
  useCreateManualCase,
  useDeleteEvalCase,
  useSkillDryRun,
  useSkillEvalCases,
  useSkillEvalRuns,
  useStartSkillRun,
  useUpdateEvalCase,
} from "../../../../../../../lib/hooks/evals";
import { ApiError } from "../../../../../../../lib/api";
import { ArmsTable } from "./ArmsTable";
import { SkillCaseRow } from "./SkillCaseRow";
import { SkillCompareModal } from "./SkillCompareModal";
import { fmtPts } from "./skill-evals.utils";

const START_ERRORS = ["skill_not_found", "eval_run_in_progress", "no_confirmed_cases", "provider_not_configured"];
const cell = { padding: "6px 8px", textAlign: "left", fontSize: 13 } as const;

export function SkillEvalsTab({ skillId }: { skillId: string }) {
  const t = useTranslations("eval.skillEvals");
  const tr = useTranslations("eval.run");
  const tc = useTranslations("eval.cases");
  const ts = useTranslations("eval.scope");
  const { data: cases, isLoading } = useSkillEvalCases(skillId);
  const { data: runs } = useSkillEvalRuns(skillId);
  const start = useStartSkillRun(skillId);
  const update = useUpdateEvalCase();
  const del = useDeleteEvalCase();
  const dryRun = useSkillDryRun(skillId);
  const create = useCreateManualCase({ kind: "skill", id: skillId });
  const [creating, setCreating] = React.useState(false);
  const [editing, setEditing] = React.useState<EvalCaseRecord | null>(null);
  const [deleting, setDeleting] = React.useState<EvalCaseRecord | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [comparing, setComparing] = React.useState(false);

  const all = runs ?? [];
  const latest: EvalSuiteRun | undefined = fullSuiteRuns(all).find(
    (r) => r.status === "completed" || r.status === "partial",
  );
  const running = start.isPending || all.some((r) => r.status === "running");
  const { passing, total } = passingCounts(cases ?? []);
  const code = start.error instanceof ApiError ? start.error.code : undefined;
  const startError = start.isError ? t(`startError.${START_ERRORS.includes(code ?? "") ? code : "generic"}`) : null;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const pair = selected.length === 2 ? all.filter((r) => selected.includes(r.id)) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
          <div>
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>{t("metricsTitle")}</h2>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("metricsSubtitle")}</div>
          </div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
            <CallCountHint count={callCount("run_skill", total)} />
            <Button kind="primary" size="sm" disabled={running} aria-busy={running} onClick={() => start.mutate()}>
              {running ? t("running") : t("runSkillEvals")}
            </Button>
          </div>
        </div>
        {startError && (
          <div role="alert" style={{ color: "var(--crit)", fontSize: 12, marginBottom: 8 }}>
            {startError}
          </div>
        )}
        {latest?.arms ? (
          <>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t("latestRun")}</div>
            <ArmsTable run={latest} />
            <div style={{ marginTop: 6 }}>
              <RunMeta run={latest} />
            </div>
          </>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>{t("noRuns")}</div>
        )}
      </section>

      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700 }}>{t("casesHeading")}</h2>
          <Badge mono>{tc("badge", { passing, total })}</Badge>
          <div style={{ marginLeft: "auto" }}>
            <Button kind="secondary" size="sm" onClick={() => setCreating(true)}>
              {t("newCase")}
            </Button>
          </div>
        </div>
        {isLoading ? (
          <div style={{ color: "var(--text-muted)" }}>{t("loadingCases")}</div>
        ) : !cases?.length ? (
          <div style={{ color: "var(--text-muted)", marginTop: 8 }}>{t("emptyCases")}</div>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0" }}>
            {cases.map((c) => (
              <SkillCaseRow
                key={c.id}
                c={c}
                busy={update.isPending}
                onConfirm={() => update.mutate({ id: c.id, patch: { status: "confirmed" } })}
                onEdit={() => setEditing(c)}
                onDelete={() => setDeleting(c)}
              />
            ))}
          </ul>
        )}
      </section>

      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700 }}>{t("history")}</h2>
          <Button size="sm" disabled={pair.length !== 2} onClick={() => setComparing(true)}>
            {tr("compare")}
          </Button>
          {selected.length !== 2 && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("compareHint")}</span>}
        </div>
        {all.length > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {all.map((r) => {
                const label = new Date(r.started_at).toLocaleString("en-US");
                return (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={cell}>
                      <input
                        type="checkbox"
                        aria-label={tr("selectForCompare", { label })}
                        checked={selected.includes(r.id)}
                        onChange={() => toggle(r.id)}
                      />
                    </td>
                    <td style={cell}>{label}</td>
                    <td style={cell}>
                      {tr(`status.${r.status}`)}
                      {r.scope === "single_case" && <> · {ts("single_case")}</>}
                    </td>
                    <td style={cell}>
                      {t("arms.treatment")} {r.passed}/{r.total}
                    </td>
                    <td style={cell}>
                      {t("metric.recall")} {t("arms.delta")} {fmtPts(r.arms?.delta.recall)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {creating && (
        <CaseEditorModal
          owner={{ kind: "skill", id: skillId }}
          onClose={() => setCreating(false)}
          onDryRun={(body) => dryRun.mutateAsync(body)}
          onSave={async (body) => {
            await create.mutateAsync(body);
            setCreating(false);
          }}
        />
      )}
      {editing && <EvalCaseModal c={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          danger
          title={tc("deleteTitle")}
          body={tc("deleteBody", { name: deleting.name })}
          confirmLabel={tc("deleteConfirm")}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            del.mutate(deleting.id);
            setDeleting(null);
          }}
        />
      )}
      {comparing && pair.length === 2 && (
        <SkillCompareModal runs={[pair[0]!, pair[1]!]} onClose={() => setComparing(false)} />
      )}
    </div>
  );
}
