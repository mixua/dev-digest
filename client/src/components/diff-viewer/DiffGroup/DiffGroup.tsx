/* DiffGroup — collapsible Smart Diff group with a sticky header. Strings come via props. */
"use client";

import React from "react";
import type { ReactNode } from "react";
import { Icon } from "@devdigest/ui";
import { chevronFor } from "../styles";
import { ROLE_COLOR, COLLAPSED_ROLES } from "../constants";

export function DiffGroup({
  role,
  label,
  hint,
  filesLabel,
  findingFiles,
  hasFocus,
  children,
}: {
  role: string;
  label: string;
  hint: string;
  filesLabel: string;
  findingFiles: number;
  /** Contains the deep-linked file: start open even if the role is collapsed by default. */
  hasFocus?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = React.useState(!!hasFocus || !COLLAPSED_ROLES.includes(role));
  React.useEffect(() => {
    if (hasFocus) setOpen(true);
  }, [hasFocus]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          position: "sticky",
          top: 0,
          zIndex: 2,
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "8px 12px",
          background: "var(--bg-surface)",
          border: "1px solid var(--border)",
          borderRadius: 7,
          color: "var(--text-primary)",
          cursor: "pointer",
          textAlign: "left",
          font: "inherit",
        }}
      >
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <span
          aria-hidden
          style={{ width: 10, height: 10, borderRadius: 2, background: ROLE_COLOR[role] ?? "var(--text-muted)" }}
        />
        <span style={{ fontSize: 13, fontWeight: 600 }}>{label}</span>
        <span style={{ fontSize: 12, color: "var(--text-muted)", flex: 1 }}>{hint}</span>
        {findingFiles > 0 && (
          <span className="tnum" style={{ fontSize: 12, color: "var(--sugg)" }}>
            ● {findingFiles}
          </span>
        )}
        <span className="tnum" style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {filesLabel}
        </span>
      </button>
      {open && children}
    </div>
  );
}
