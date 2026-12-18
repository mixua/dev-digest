/* EvalCasePreviewModal — read-only preview of the proposed eval case; nothing persists until Save. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalDryRunResult } from "@devdigest/shared";
import { Button, FormField, Modal, TextInput, Textarea } from "@devdigest/ui";
import { CallCountHint, DryRunResult, callCount, isOutdated } from "@/components/eval";
import { useEvalCasePreview, useCreateEvalCase, useFindingDryRun } from "@/lib/hooks/evals";
import { useToast } from "@/lib/toast";

const KNOWN_ERRORS = new Set([
  "finding_undecided",
  "finding_has_no_agent",
  "diff_unavailable",
  "fragment_too_large",
  "invalid_range",
  "finding_not_found",
]);

const pre: React.CSSProperties = {
  margin: 0,
  padding: 10,
  maxHeight: 220,
  overflow: "auto",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
  fontSize: 12,
  background: "var(--bg-sunken, var(--bg-elevated))",
  border: "1px solid var(--border)",
  borderRadius: 6,
};

const DRY_ERRORS = new Set(["invalid_range", "provider_not_configured", "llm_failed", "eval_timeout", "rate_limited"]);
const dryCode = (e: unknown) => {
  const c = (e as { code?: string } | null)?.code;
  return c && DRY_ERRORS.has(c) ? c : "generic";
};

const errCode = (e: unknown) => {
  const c = (e as { code?: string } | null)?.code;
  return c && KNOWN_ERRORS.has(c) ? c : "generic";
};

export function EvalCasePreviewModal({
  findingId,
  prId,
  onClose,
}: {
  findingId: string;
  prId?: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("eval.caseFromFinding");
  const toast = useToast();
  const preview = useEvalCasePreview(findingId);
  const create = useCreateEvalCase(prId);
  const dry = useFindingDryRun(findingId);
  const tAll = useTranslations("eval");
  const [last, setLast] = React.useState<{ inputs: unknown; result: EvalDryRunResult } | null>(null);

  const [name, setName] = React.useState<string | null>(null);
  const [start, setStart] = React.useState<string | null>(null);
  const [end, setEnd] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState<string | null>(null);

  const p = preview.data;
  const nameV = name ?? p?.name ?? "";
  const startV = start ?? String(p?.start_line ?? "");
  const endV = end ?? String(p?.end_line ?? "");
  const notesV = notes ?? p?.notes ?? "";
  const startN = Number(startV);
  const endN = Number(endV);
  const rangeOk = Number.isInteger(startN) && Number.isInteger(endN) && startN >= 1 && endN >= startN;
  const draft = p?.expectation === "must_not_flag";

  const dryInputs = { name: nameV.trim(), start_line: startN, end_line: endN };
  const runCase = () =>
    dry.mutate(dryInputs, { onSuccess: (result) => setLast({ inputs: dryInputs, result }) });
  const busy = create.isPending || dry.isPending;

  const save = () =>
    create.mutate(
      {
        findingId,
        body: { name: nameV.trim(), start_line: startN, end_line: endN, notes: notesV },
      },
      {
        onSuccess: () => {
          toast.success(t("created"));
          onClose();
        },
      },
    );

  return (
    <Modal
      width={720}
      title={t("modalTitle")}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          <Button kind="secondary" onClick={onClose}>{t("cancel")}</Button>
          <CallCountHint count={callCount("run_case")} />
          <Button
            kind="secondary"
            onClick={runCase}
            aria-busy={dry.isPending}
            disabled={!p || !nameV.trim() || !rangeOk || busy}
          >
            {dry.isPending ? tAll("runCase.running") : tAll("runCase.label")}
          </Button>
          <Button
            kind="primary"
            onClick={save}
            aria-busy={create.isPending}
            disabled={!p || !nameV.trim() || !rangeOk || busy}
          >
            {create.isPending ? t("saving") : draft ? t("saveDraft") : t("save")}
          </Button>
        </div>
      }
    >
      <div style={{ padding: "18px 24px", display: "flex", flexDirection: "column", gap: 14 }}>
        {preview.isLoading && <div role="status">{t("loading")}</div>}
        {preview.isError && (
          <div role="alert" style={{ color: "var(--crit)" }}>
            {t(`errors.${errCode(preview.error)}`)}
          </div>
        )}
        {p && (
          <>
            <FormField label={t("name")} required>
              <TextInput value={nameV} onChange={setName} />
            </FormField>
            <div>
              <strong>{t("expectation")}: </strong>
              {draft ? t("expectationMustNotFlag") : t("expectationMustFind")}
            </div>
            <div><strong>{t("file")}: </strong><code>{p.file}</code></div>
            <div style={{ display: "flex", gap: 12 }}>
              <FormField label={t("startLine")}>
                <TextInput value={startV} onChange={setStart} mono />
              </FormField>
              <FormField label={t("endLine")}>
                <TextInput value={endV} onChange={setEnd} mono />
              </FormField>
            </div>
            {!rangeOk && (
              <div role="alert" style={{ color: "var(--crit)" }}>{t("errors.invalid_range")}</div>
            )}
            <div><strong>{t("severity")}: </strong>{p.severity}</div>
            <div><strong>{t("category")}: </strong>{p.category}</div>
            <div>
              <strong>{t("sourcePr")}: </strong>
              {p.input_meta.repo_full_name}#{p.input_meta.pr_number}
            </div>
            <div>
              <strong>{t("prMeta")}</strong>
              <pre style={pre}>
                {p.input_meta.title}
                {"\n"}
                {p.input_meta.author}
                {p.input_meta.description ? `\n\n${p.input_meta.description}` : ""}
              </pre>
            </div>
            <div>
              <strong>{t("fragment")}</strong>
              <pre style={pre}>{p.input_diff}</pre>
            </div>
            <FormField label={t("notes")}>
              <Textarea value={notesV} onChange={setNotes} />
            </FormField>
          </>
        )}
        {last && <DryRunResult result={last.result} outdated={isOutdated(last.inputs, dryInputs)} />}
        {dry.isError && (
          <div role="alert" style={{ color: "var(--crit)" }}>
            {tAll(`caseEditor.errors.${dryCode(dry.error)}`)}
          </div>
        )}
        {create.isError && (
          <div role="alert" style={{ color: "var(--crit)" }}>
            {t(`errors.${errCode(create.error)}`)}
          </div>
        )}
      </div>
    </Modal>
  );
}
