"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, TextInput } from "@devdigest/ui";
import type { EvalCaseRecord, EvalExpectation, UpdateEvalCaseBody } from "@devdigest/shared";
import { useUpdateEvalCase } from "../../../../../../../lib/hooks/evals";
import { ApiError } from "../../../../../../../lib/api";

const fieldStyle = { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, marginBottom: 12 } as const;
const boxStyle = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 7,
  border: "1px solid var(--border-strong)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  fontSize: 13,
} as const;
const preStyle = { ...boxStyle, maxHeight: 180, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 } as const;

/** View/edit one case. Fragment and PR meta are read-only plain text; expectation editable for drafts only. */
export function EvalCaseModal({ c, onClose }: { c: EvalCaseRecord; onClose: () => void }) {
  const t = useTranslations("eval.cases");
  const update = useUpdateEvalCase();
  const [name, setName] = React.useState(c.name);
  const [notes, setNotes] = React.useState(c.notes ?? "");
  const [start, setStart] = React.useState(String(c.start_line ?? ""));
  const [end, setEnd] = React.useState(String(c.end_line ?? ""));
  const [expectation, setExpectation] = React.useState<EvalExpectation>(c.expectation);
  const [error, setError] = React.useState<string | null>(null);
  const [diff, setDiff] = React.useState(c.input_diff);
  const isDraft = c.status === "draft";
  const isManual = c.origin === "manual";

  const save = () => {
    const patch: UpdateEvalCaseBody = { name, notes };
    if (start !== "") patch.start_line = Number(start);
    if (end !== "") patch.end_line = Number(end);
    if (isManual && diff !== c.input_diff) patch.input_diff = diff;
    if (isDraft) patch.expectation = expectation;
    setError(null);
    update.mutate(
      { id: c.id, patch },
      {
        onSuccess: onClose,
        onError: (e) =>
          setError(
            e instanceof ApiError && e.code === "invalid_range"
              ? t("invalidRange")
              : e instanceof ApiError && e.code === "invalid_diff"
                ? t("invalidDiff")
                : e instanceof ApiError && e.code === "fragment_too_large"
                  ? t("fragmentTooLarge")
              : e instanceof ApiError && e.status === 422
                ? t("validationError")
                : t("saveError"),
          ),
      },
    );
  };

  return (
    <Modal
      width={640}
      title={t("modalTitle", { name: c.name })}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          {error && (
            <span role="alert" style={{ color: "var(--crit)", fontSize: 12, marginRight: "auto" }}>
              {error}
            </span>
          )}
          <Button kind="secondary" onClick={onClose}>
            {t("close")}
          </Button>
          <Button kind="primary" disabled={update.isPending || !name.trim() || !diff.trim()} onClick={save}>
            {update.isPending ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div style={{ padding: 24 }}>
        <label style={fieldStyle}>
          {t("name")}
          <TextInput value={name} onChange={setName} aria-label={t("name")} />
        </label>
        <label style={fieldStyle}>
          {t("notes")}
          <textarea value={notes} rows={3} onChange={(e) => setNotes(e.target.value)} style={boxStyle} />
        </label>
        <label style={fieldStyle}>
          {t("expectationLabel")}
          <select
            value={expectation}
            disabled={!isDraft}
            onChange={(e) => setExpectation(e.target.value as EvalExpectation)}
            style={boxStyle}
          >
            <option value="must_find">{t("expectation.must_find")}</option>
            <option value="must_not_flag">{t("expectation.must_not_flag")}</option>
          </select>
        </label>
        <div style={{ display: "flex", gap: 12 }}>
          <label style={{ ...fieldStyle, flex: 1 }}>
            {t("startLine")}
            <TextInput type="number" value={start} onChange={setStart} aria-label={t("startLine")} />
          </label>
          <label style={{ ...fieldStyle, flex: 1 }}>
            {t("endLine")}
            <TextInput type="number" value={end} onChange={setEnd} aria-label={t("endLine")} />
          </label>
        </div>
        {isManual ? (
          <label style={fieldStyle}>
            {t("diffEditable")}
            <textarea
              className="mono"
              value={diff}
              rows={8}
              onChange={(e) => setDiff(e.target.value)}
              style={{ ...boxStyle, fontSize: 12 }}
            />
          </label>
        ) : (
          <div style={fieldStyle}>
            {t("fragment")}
            <pre className="mono" style={preStyle}>
              {c.input_diff}
            </pre>
          </div>
        )}
        <div style={fieldStyle}>
          {t("prMeta")}
          <pre className="mono" style={preStyle}>
            {JSON.stringify(c.input_meta, null, 2)}
          </pre>
        </div>
      </div>
    </Modal>
  );
}
