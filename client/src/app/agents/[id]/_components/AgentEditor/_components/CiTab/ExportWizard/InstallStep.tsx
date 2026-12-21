"use client";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { ErrorNote } from "./ErrorNote";

export function InstallStep({
  repo,
  agentName,
  count,
  action,
  onAction,
  error,
}: {
  repo: string;
  agentName: string;
  count: number;
  action: "open_pr" | "files";
  onAction: (a: "open_pr" | "files") => void;
  error: unknown;
}) {
  const t = useTranslations("ci.exportWizard");
  const opt = (value: "open_pr" | "files", title: React.ReactNode, body: string) => (
    <label key={value} style={{ display: "flex", gap: 10, padding: 14, borderRadius: 10, border: `1px solid ${action === value ? "var(--accent)" : "var(--border-strong)"}`, background: "var(--bg-surface)" }}>
      <input type="radio" name="ci-action" checked={action === value} onChange={() => onAction(value)} />
      <span style={{ display: "grid", gap: 2 }}>
        <strong>{title}</strong>
        <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{body}</span>
      </span>
    </label>
  );
  return (
    <div role="radiogroup" aria-label={t("steps.install")} style={{ display: "grid", gap: 10 }}>
      {opt("open_pr", <>{t("install.prTitle")} <Badge>{t("install.recommended")}</Badge></>, t("install.prBody", { repo, agentName, count }))}
      {opt("files", t("install.zipTitle"), t("install.zipBody"))}
      <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "4px 0 0" }}>{t("install.legacyNote")}</p>
      <ErrorNote error={error} />
    </div>
  );
}
