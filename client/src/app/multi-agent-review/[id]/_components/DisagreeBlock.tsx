"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, SeverityBadge, Toggle, type Severity } from "@devdigest/ui";
import type { FindingGroup, GroupTake } from "@devdigest/shared";

function Take({ take }: { take: GroupTake }) {
  const t = useTranslations("multiAgentReview.disagree");
  const v = take.verdict;
  return (
    <div style={{ padding: "10px 14px", background: "var(--bg-elevated)" }}>
      <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 4 }}>{take.agent_name}</div>
      {v === "did_not_flag" || v === "failed" || v === "pending" ? (
        <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)" }}>
          {v === "did_not_flag" ? t("didNotFlag") : t(v)}
        </span>
      ) : (
        <SeverityBadge severity={v as Severity} />
      )}
    </div>
  );
}

function GroupRow({ g }: { g: FindingGroup }) {
  const t = useTranslations("multiAgentReview.disagree");
  const [open, setOpen] = React.useState(false);
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", background: "var(--bg-elevated)" }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", border: "none", borderBottom: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", textAlign: "left", cursor: "pointer" }}
      >
        <Icon.ChevronDown size={13} style={{ color: "var(--text-muted)", transform: open ? "none" : "rotate(-90deg)" }} />
        <span className="mono" style={{ fontSize: 12 }}>{t("location", { file: g.file, line: g.line })}</span>
        <span style={{ fontSize: 13, fontWeight: 600, marginLeft: 6 }}>{g.title}</span>
      </button>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(g.takes.length, 1)}, minmax(0, 1fr))`, gap: 1, background: "var(--border)" }}>
        {g.takes.map((tk) => <Take key={tk.run_id} take={tk} />)}
      </div>
      {open && (
        <div style={{ padding: "10px 14px", borderTop: "1px solid var(--border)" }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)", marginBottom: 6 }}>{t("members")}</div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {g.members.map((m) => (
              <li key={m.finding_id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12.5 }}>
                <span style={{ fontWeight: 600, color: "var(--text-secondary)" }}>{m.agent_name}</span>
                <SeverityBadge severity={m.severity as Severity} />
                <span>{m.title}</span>
                <span className="mono" style={{ color: "var(--text-muted)", fontSize: 11.5 }}>
                  {t("memberRange", { file: g.file, start: m.start_line, end: m.end_line })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function DisagreeBlock({ groups }: { groups: FindingGroup[] }) {
  const t = useTranslations("multiAgentReview.disagree");
  const [onlyConflicts, setOnlyConflicts] = React.useState(false);
  const shown = onlyConflicts ? groups.filter((g) => g.is_conflict) : groups;
  return (
    <div style={{ padding: "22px 28px 40px" }}>
      <SectionLabel
        icon="Activity"
        right={
          groups.length > 0 && (
            <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "var(--text-secondary)" }}>
              {t("onlyConflicts")}
              <Toggle on={onlyConflicts} onChange={setOnlyConflicts} size={15} />
            </label>
          )
        }
      >
        {t("title")}
      </SectionLabel>
      {groups.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("noFindings")}</div>
      ) : shown.length === 0 ? (
        <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{t("noConflicts")}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((g) => <GroupRow key={g.id} g={g} />)}
        </div>
      )}
    </div>
  );
}
