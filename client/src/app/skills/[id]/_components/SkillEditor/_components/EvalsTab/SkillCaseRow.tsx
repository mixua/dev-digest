"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalCaseRecord } from "@devdigest/shared";
import { caseStatus, severityCategory } from "@/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/helpers";

interface Props {
  c: EvalCaseRecord;
  busy?: boolean;
  onConfirm: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const muted = { color: "var(--text-muted)", fontSize: 12 } as const;

/** Same layout as the agent case row (AC-13) without per-row Run: skill runs are suite-level. */
export function SkillCaseRow({ c, busy, onConfirm, onEdit, onDelete }: Props) {
  const t = useTranslations("eval.cases");
  const status = caseStatus(c);
  const range = c.file && c.start_line != null ? `${c.file}:${c.start_line}–${c.end_line}` : null;
  const sevCat = c.expectation === "must_find" ? severityCategory(c) : null;
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
      <span style={{ width: 90, fontSize: 13, fontWeight: 600 }}>{t(`status.${status}`)}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>
          {c.name} <span style={muted}>{t(`expectation.${c.expectation}`)}</span>
        </div>
        <div style={muted} className="mono">
          {range}
          {range && " · "}
          {sevCat ?? t("empty")}
        </div>
      </div>
      {status === "draft" && (
        <Button kind="secondary" size="sm" disabled={busy} onClick={onConfirm}>
          {t("confirm")}
        </Button>
      )}
      <Button kind="secondary" size="sm" onClick={onEdit} aria-label={`${t("edit")} ${c.name}`}>
        {t("edit")}
      </Button>
      <Button kind="secondary" size="sm" onClick={onDelete} aria-label={`${t("delete")} ${c.name}`}>
        {t("delete")}
      </Button>
    </li>
  );
}
