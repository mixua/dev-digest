"use client";
import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { CiInstallation } from "@devdigest/shared";
import { relativeTime } from "@/app/repos/[repoId]/pulls/helpers";

const GITHUB_PR = /^https:\/\/github\.com\//;

export function InstallationRow({ inst, onUpdate }: { inst: CiInstallation; onUpdate: () => void }) {
  const t = useTranslations("ci.ciTab");
  const tv = useTranslations("ci.runs");
  const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--border, #e5e5e5)", flexWrap: "wrap" };
  return (
    <li style={row}>
      <strong style={{ fontFamily: "monospace" }}>{inst.repo}</strong>
      <span>{t("target")}</span>
      <Badge>{t(`status.${inst.status}`)}</Badge>
      {inst.status === "pr_open" && inst.pr_url && GITHUB_PR.test(inst.pr_url) && (
        <a href={inst.pr_url} target="_blank" rel="noopener noreferrer">{t("viewPr")}</a>
      )}
      <code>{inst.workflow_version.slice(0, 7)}</code>
      {inst.out_of_date && <Badge>{t("outOfDate")}</Badge>}
      <span style={{ marginLeft: "auto" }}>
        {inst.last_run
          ? `${tv(`verdict.${inst.last_run.verdict}`)} · ${relativeTime(inst.last_run.ran_at)}`
          : t("noRunsYet")}
      </span>
      <Button size="sm" onClick={onUpdate}>{t("updateConfig")}</Button>
    </li>
  );
}
