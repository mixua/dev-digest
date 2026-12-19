"use client";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api";
import { KNOWN_ERRORS } from "./constants";

/** Maps an API error code to its exportWizard.errors.* text (+ workflow violations). */
export function ErrorNote({ error }: { error: unknown }) {
  const t = useTranslations("ci.exportWizard");
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : undefined;
  const known = code && KNOWN_ERRORS.includes(code) ? code : "generic";
  const raw = error instanceof ApiError ? (error.details as { violations?: unknown[] } | undefined)?.violations : undefined;
  const violations = known === "workflow_insecure" && Array.isArray(raw) ? raw.map(String) : [];
  return (
    <div role="alert" style={{ color: "var(--crit)", fontSize: 13, padding: "8px 0" }}>
      {known === "workflow_insecure" && <strong>{t("workflowInsecureHeading")}</strong>}
      {known !== "workflow_insecure" && t(`errors.${known}`)}
      {violations.length > 0 && (
        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
          {violations.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
