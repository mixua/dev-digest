"use client";
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useActiveRepo } from "@/lib/repo-context";
import { useCiPreview, useExportCi } from "@/lib/hooks/ci";
import { downloadZip, STEP_KEYS } from "./constants";
import { useExportWizard, type WizardInitial } from "./useExportWizard";
import { TargetStep } from "./TargetStep";
import { PreviewStep } from "./PreviewStep";
import { ConfigureStep } from "./ConfigureStep";
import { InstallStep } from "./InstallStep";
import { SuccessState } from "./SuccessState";

export interface ExportWizardProps {
  agent: Agent;
  open: boolean;
  onClose: () => void;
  initial?: WizardInitial;
}

/** Mounted only while open, so closing drops all state and issues no request (AC-6). */
export function ExportWizard({ open, ...props }: ExportWizardProps) {
  return open ? <Wizard {...props} /> : null;
}

function Wizard({ agent, onClose, initial }: Omit<ExportWizardProps, "open">) {
  const t = useTranslations("ci.exportWizard");
  const { repos, activeRepo } = useActiveRepo();
  const [s, set] = useExportWizard(agent, initial);
  const preview = useCiPreview(agent.id);
  const exp = useExportCi(agent.id);
  const body = useRef<HTMLDivElement>(null);

  const repo = s.repo || activeRepo?.full_name || repos[0]?.full_name || "";
  const edited = s.editedWorkflow !== null;

  // Focus first control on open / step change; restore focus to the trigger on close (G13).
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    return () => prev?.focus?.();
  }, []);
  useEffect(() => {
    body.current?.querySelector<HTMLElement>("select, input:not(:disabled), button:not(:disabled), textarea")?.focus();
  }, [s.step]);

  // Regenerate the preview when options change, unless the workflow was edited by hand (AC-13).
  const { mutate } = preview;
  const key = `${repo}|${s.triggers.join()}|${s.postAs}|${s.ciFailOn}`;
  useEffect(() => {
    if (s.step < 1 || !repo || edited || s.triggers.length === 0) return;
    mutate({ repo, target: "gha", post_as: s.postAs, triggers: s.triggers, ci_fail_on: s.ciFailOn });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.step >= 1, key, edited, mutate]);

  const fileCount = preview.data ? preview.data.files.length + preview.data.runner.files : 0;
  const canContinue =
    s.step === 0 ? !!repo : s.step === 1 ? !!preview.data && !preview.isPending : s.step === 2 ? s.triggers.length > 0 : true;

  const install = () =>
    exp.mutate(
      {
        repo,
        target: "gha",
        action: s.action,
        post_as: s.postAs,
        triggers: s.triggers,
        ci_fail_on: s.ciFailOn,
        workflow_override: s.editedWorkflow ?? undefined,
      },
      {
        onSuccess: (result) => {
          if (result.zip) downloadZip(result.zip);
          set({ result });
        },
      },
    );

  const footer = s.result ? (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <Button kind="primary" onClick={onClose}>{t("success.close")}</Button>
    </div>
  ) : (
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <Button kind="ghost" disabled={s.step === 0 || exp.isPending} onClick={() => set({ step: s.step - 1 })}>{t("back")}</Button>
      {s.step < 3 ? (
        <Button kind="primary" disabled={!canContinue} onClick={() => set({ step: s.step + 1 })}>{t("continue")}</Button>
      ) : (
        <Button kind="primary" loading={exp.isPending} disabled={!preview.data} onClick={install}>
          {exp.isPending ? t("installing") : t("installAction")}
        </Button>
      )}
    </div>
  );

  return (
    <Modal width={820} title={t("title")} subtitle={t("subtitle", { agentName: agent.name })} onClose={onClose} footer={footer}>
      <div style={{ padding: "16px 24px 0" }}>
        <ExportWizardSteps step={s.result ? 4 : s.step} labels={STEP_KEYS.map((k) => t(`steps.${k}`))} />
      </div>
      <div ref={body} style={{ padding: 24 }}>
        {s.result ? (
          <SuccessState result={s.result} />
        ) : s.step === 0 ? (
          <TargetStep repos={repos} repo={repo} onRepo={(r) => set({ repo: r })} />
        ) : s.step === 1 ? (
          <PreviewStep preview={preview.data} loading={preview.isPending} error={preview.error} edited={s.editedWorkflow} onEdit={(v) => set({ editedWorkflow: v })} />
        ) : s.step === 2 ? (
          <ConfigureStep triggers={s.triggers} postAs={s.postAs} ciFailOn={s.ciFailOn} locked={edited} onChange={set} />
        ) : (
          <InstallStep repo={repo} agentName={agent.name} count={fileCount} action={s.action} onAction={(action) => set({ action })} error={exp.error} />
        )}
      </div>
    </Modal>
  );
}
