"use client";

import { useTranslations } from "next-intl";
import { Modal } from "@devdigest/ui";
import { RunMeta, fmtCost } from "../../../components/eval";
import { useEvalRun } from "../../../lib/hooks/evals";

/** Per-case results of one run (AC-40). All finding text is rendered as plain text. */
export function RunDetailModal({ runId, onClose }: { runId: string; onClose: () => void }) {
  const t = useTranslations("eval.run");
  const { data: run, isLoading, isError } = useEvalRun(runId);
  const tt = useTranslations("eval.dashboard");

  return (
    <Modal
      width={820}
      title={
        run
          ? run.owner_kind === "skill"
            ? t("detailTitleSkill", { skill: run.skill_name ?? run.skill_id ?? "" })
            : t("detailTitle", { agent: run.agent_name ?? run.agent_id })
          : t("loading")
      }
      subtitle={run && <RunMeta run={run} />}
      onClose={onClose}
    >
      <div style={{ padding: "12px 24px", display: "grid", gap: 12 }}>
        {isLoading && <div role="status">{t("loading")}</div>}
        {isError && <div role="alert">{tt("loadError")}</div>}
        {run?.status === "running" && <div role="status">{t("runningNote")}</div>}
        {run?.status_reason && <div>{t(`reason.${run.status_reason}`)}</div>}
        {run && run.results.length === 0 && <div>{t("noResults")}</div>}
        {run?.results.map((r) => {
          return (
            <section key={r.id} style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10 }}>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontWeight: 600 }}>
                {r.arm !== "agent" && <span>[{t(`arm.${r.arm}`)}]</span>}
                <span>{t(`outcome.${r.outcome}`)}</span>
                <span>{r.case_snapshot.name}</span>
                <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                  {t(`expectation.${r.case_snapshot.expectation}`)} · {r.case_snapshot.file}:
                  {r.case_snapshot.start_line}–{r.case_snapshot.end_line}
                </span>
              </div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {t("expectedGot", { expected: r.expected_count, got: r.got_count })} ·{" "}
                {t("duration", { seconds: (r.duration_ms / 1000).toFixed(1) })} · {fmtCost(r.cost_usd)}
              </div>
              {r.error_reason && (
                <div style={{ fontSize: 12 }}>
                  {t(r.outcome === "skipped" ? "skipReason" : "errorReason", { reason: r.error_reason })}
                </div>
              )}
              {r.missed && <div style={{ fontSize: 12 }}>{t("missed")}</div>}
              <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>
                {r.findings.map(({ finding, classification }) => (
                  <li key={finding.id}>
                    {t(`classification.${classification}`)}: {finding.title}
                  </li>
                ))}
              </ul>
              {r.findings.length === 0 && <div style={{ fontSize: 12 }}>{t("noFindings")}</div>}
              {r.dropped.length > 0 && (
                <div style={{ fontSize: 12, marginTop: 6 }}>
                  <div style={{ fontWeight: 600 }}>{t("droppedHeading")}</div>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {r.dropped.map((d) => (
                      <li key={d.finding.id}>{t("droppedReason", { title: d.finding.title, reason: d.reason })}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
