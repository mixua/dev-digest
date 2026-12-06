/* Findings whose line isn't in this file's rendered patch (or there is no patch). */
import type { ReactNode } from "react";
import type { FindingRecord } from "@devdigest/shared";
import { s } from "../styles";

export function FindingsOutsidePatch({
  findings,
  renderFinding,
  title,
}: {
  findings: FindingRecord[];
  renderFinding: (f: FindingRecord) => ReactNode;
  title?: string;
}) {
  if (findings.length === 0) return null;
  return (
    <div style={s.findingsOutside}>
      {title && <div style={s.findingsTitle}>{title}</div>}
      {findings.map((f) => (
        <div key={f.id}>{renderFinding(f)}</div>
      ))}
    </div>
  );
}
