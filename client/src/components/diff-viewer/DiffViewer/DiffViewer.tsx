/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline.
   Optional `groups` (Smart Diff) render the files grouped by role. */
"use client";

import React from "react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord, SmartDiffGroup } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { type DiffCommentApi } from "../comments";
import { s } from "../styles";
import { FileCard } from "../FileCard";
import { DiffGroup } from "../DiffGroup";

export interface DiffGroupLabels {
  /** Role → display label / subtitle. */
  label: (role: string) => string;
  hint: (role: string) => string;
  filesCount: (count: number) => string;
}

export function DiffViewer({
  files,
  commenting,
  groups,
  groupLabels,
  findingsByPath,
  renderFinding,
  findingsDotLabel,
  findingsOutsideTitle,
  focusFile,
  focusLine,
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  groups?: SmartDiffGroup[];
  groupLabels?: DiffGroupLabels;
  findingsByPath?: Record<string, FindingRecord[]>;
  renderFinding?: (f: FindingRecord) => ReactNode;
  findingsDotLabel?: string;
  findingsOutsideTitle?: string;
  focusFile?: string;
  focusLine?: number;
}) {
  const t = useTranslations("shell");
  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }
  const card = (f: PrFile) => (
    <FileCard
      key={f.path}
      file={f}
      commenting={commenting}
      findings={findingsByPath?.[f.path]}
      renderFinding={renderFinding}
      findingsDotLabel={findingsDotLabel}
      findingsOutsideTitle={findingsOutsideTitle}
      focusFile={focusFile}
      focusLine={focusLine}
    />
  );
  if (groups && groups.length > 0 && groupLabels) {
    const byPath = new Map(files.map((f) => [f.path, f]));
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {groups.map((g) => {
          const groupFiles = g.files.map((gf) => byPath.get(gf.path)).filter((f): f is PrFile => !!f);
          return (
            <DiffGroup
              key={g.role}
              role={g.role}
              label={groupLabels.label(g.role)}
              hint={groupLabels.hint(g.role)}
              filesLabel={groupLabels.filesCount(g.files.length)}
              findingFiles={g.files.filter((gf) => gf.finding_lines.length > 0).length}
              hasFocus={!!focusFile && g.files.some((gf) => gf.path === focusFile)}
            >
              <div style={s.list}>{groupFiles.map(card)}</div>
            </DiffGroup>
          );
        })}
      </div>
    );
  }
  return <div style={s.list}>{files.map(card)}</div>;
}
