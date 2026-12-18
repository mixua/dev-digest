/* CaseEditorModal — author a manual eval case (agent or skill owner); Run case = dry-run, Save persists. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, SelectInput, TextInput, Textarea } from "@devdigest/ui";
import type { EvalDryRunResult, ManualEvalCaseBody } from "@devdigest/shared";
import { CallCountHint } from "./CallCountHint";
import { DryRunResult } from "./DryRunResult";
import { fileFromDiff, isOutdated } from "./eval.utils";

const KNOWN_ERRORS = new Set([
  "invalid_diff",
  "fragment_too_large",
  "invalid_range",
  "provider_not_configured",
  "llm_failed",
  "eval_timeout",
  "rate_limited",
  "validation_error",
]);
const SEVERITIES = ["CRITICAL", "WARNING", "SUGGESTION"];
const CATEGORIES = ["bug", "security", "perf", "style", "test"];

const errCode = (e: unknown) => {
  const c = (e as { code?: string } | null)?.code;
  return c && KNOWN_ERRORS.has(c) ? c : "generic";
};

interface Props {
  owner: { kind: "agent" | "skill"; id: string };
  onClose: () => void;
  onDryRun: (body: ManualEvalCaseBody) => Promise<EvalDryRunResult>;
  onSave: (body: ManualEvalCaseBody) => Promise<unknown>;
}

export function CaseEditorModal({ owner, onClose, onDryRun, onSave }: Props) {
  const t = useTranslations("eval.caseEditor");
  const [name, setName] = React.useState("");
  const [diff, setDiff] = React.useState("");
  const [expectation, setExpectation] = React.useState<ManualEvalCaseBody["expectation"]>("must_find");
  const [start, setStart] = React.useState("");
  const [end, setEnd] = React.useState("");
  const [severity, setSeverity] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [prTitle, setPrTitle] = React.useState("");
  const [prDesc, setPrDesc] = React.useState("");
  const [busy, setBusy] = React.useState<"run" | "save" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [last, setLast] = React.useState<{ inputs: ManualEvalCaseBody; result: EvalDryRunResult } | null>(null);

  const startN = Number(start);
  const endN = Number(end);
  const rangeOk = Number.isInteger(startN) && Number.isInteger(endN) && startN >= 1 && endN >= startN;
  const valid = !!name.trim() && !!diff.trim() && rangeOk;
  const file = fileFromDiff(diff);

  const body: ManualEvalCaseBody = {
    name: name.trim(),
    input_diff: diff,
    expectation,
    start_line: startN,
    end_line: endN,
    ...(severity && { severity: severity as ManualEvalCaseBody["severity"] }),
    ...(category && { category: category as ManualEvalCaseBody["category"] }),
    ...(notes && { notes }),
    ...(prTitle && { pr_title: prTitle }),
    ...(prDesc && { pr_description: prDesc }),
  };

  const run = async () => {
    setBusy("run");
    setError(null);
    try {
      setLast({ inputs: body, result: await onDryRun(body) });
    } catch (e) {
      setError(errCode(e));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy("save");
    setError(null);
    try {
      await onSave(body);
      onClose();
    } catch (e) {
      setError(errCode(e));
      setBusy(null);
    }
  };

  const disabled = !valid || busy !== null;

  return (
    <Modal
      width={720}
      title={t("newCase")}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          <Button kind="secondary" onClick={onClose}>{t("cancel")}</Button>
          <CallCountHint count={1} />
          <Button kind="secondary" onClick={run} disabled={disabled} aria-busy={busy === "run"}>
            {busy === "run" ? t("running") : t("runCase")}
          </Button>
          <Button kind="primary" onClick={save} disabled={disabled} aria-busy={busy === "save"}>
            {busy === "save" ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div data-owner-kind={owner.kind} style={{ padding: "18px 24px", display: "flex", flexDirection: "column", gap: 4 }}>
        <FormField label={t("nameLabel")} required>
          <TextInput value={name} onChange={setName} placeholder={t("namePlaceholder")} />
        </FormField>
        <FormField label={t("inputLabel")} required>
          <Textarea value={diff} onChange={setDiff} placeholder={t("diffPlaceholder")} rows={8} mono />
        </FormField>
        <div style={{ marginBottom: 20 }}>
          <strong>{t("fileLabel")}: </strong>
          <code>{file ?? t("fileUnknown")}</code>
        </div>
        <FormField label={t("expectationLabel")} required>
          <SelectInput
            value={expectation}
            onChange={(v) => setExpectation(v as ManualEvalCaseBody["expectation"])}
            options={[
              { value: "must_find", label: t("expectationMustFind") },
              { value: "must_not_flag", label: t("expectationMustNotFlag") },
            ]}
            mono={false}
          />
        </FormField>
        <div style={{ display: "flex", gap: 12 }}>
          <FormField label={t("startLine")} required>
            <TextInput value={start} onChange={setStart} mono />
          </FormField>
          <FormField label={t("endLine")} required>
            <TextInput value={end} onChange={setEnd} mono />
          </FormField>
        </div>
        {(start !== "" || end !== "") && !rangeOk && (
          <div role="alert" style={{ color: "var(--crit)", marginBottom: 12 }}>{t("invalidRange")}</div>
        )}
        <div style={{ display: "flex", gap: 12 }}>
          <FormField label={t("severityLabel")}>
            <SelectInput
              value={severity}
              onChange={setSeverity}
              options={[{ value: "", label: t("noneOption") }, ...SEVERITIES]}
            />
          </FormField>
          <FormField label={t("categoryLabel")}>
            <SelectInput
              value={category}
              onChange={setCategory}
              options={[{ value: "", label: t("noneOption") }, ...CATEGORIES]}
            />
          </FormField>
        </div>
        <FormField label={t("notesLabel")}>
          <Textarea value={notes} onChange={setNotes} rows={3} />
        </FormField>
        <FormField label={t("prTitleLabel")}>
          <TextInput value={prTitle} onChange={setPrTitle} />
        </FormField>
        <FormField label={t("prDescriptionLabel")}>
          <Textarea value={prDesc} onChange={setPrDesc} rows={3} />
        </FormField>
        {error && (
          <div role="alert" style={{ color: "var(--crit)", marginBottom: 12 }}>
            {t(`errors.${error}`)}
          </div>
        )}
        {last && <DryRunResult result={last.result} outdated={isOutdated(last.inputs, body)} />}
      </div>
    </Modal>
  );
}
