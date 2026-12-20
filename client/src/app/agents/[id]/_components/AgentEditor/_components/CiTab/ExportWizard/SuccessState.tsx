"use client";
import { useTranslations } from "next-intl";
import type { CiExport } from "@devdigest/shared";
import { isGithubUrl } from "./constants";

export function SuccessState({ result }: { result: CiExport }) {
  const t = useTranslations("ci.exportWizard.success");
  return (
    <div role="status" style={{ display: "grid", gap: 12 }}>
      <strong style={{ color: "var(--ok)" }}>{t("title")}</strong>
      {isGithubUrl(result.pr_url) ? (
        <a href={result.pr_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>
          {t("prLink")}
        </a>
      ) : (
        result.zip && <span>{t("zipDownloaded")}</span>
      )}
      <div style={{ fontSize: 13, fontWeight: 600 }}>{t("nextSteps")}</div>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13, display: "grid", gap: 4 }}>
        <li>{t("addSecret")}</li>
        <li>{t("merge")}</li>
        <li>{t("makeRequired")}</li>
      </ol>
      <p style={{ fontSize: 12.5, color: "var(--text-secondary)", margin: 0 }}>{t("approveNote")}</p>
    </div>
  );
}
