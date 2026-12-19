"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Textarea } from "@devdigest/ui";
import type { CiPreview } from "@devdigest/shared";
import { ErrorNote } from "./ErrorNote";
import { WORKFLOW_PREFIX } from "./constants";

export function PreviewStep({
  preview,
  loading,
  error,
  edited,
  onEdit,
}: {
  preview: CiPreview | undefined;
  loading: boolean;
  error: unknown;
  edited: string | null;
  onEdit: (v: string | null) => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const [selected, setSelected] = useState<string | null>(null);
  if (error) return <ErrorNote error={error} />;
  if (!preview) return <div role="status">{t("generating")}</div>;

  const current = preview.files.find((f) => f.path === selected) ?? preview.files.find((f) => f.path.startsWith(WORKFLOW_PREFIX)) ?? preview.files[0];
  const isWorkflow = !!current && current.path.startsWith(WORKFLOW_PREFIX);
  const size = `${(preview.runner.bytes / 1024).toFixed(0)} KB`;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "240px minmax(0, 1fr)", gap: 16 }} aria-busy={loading}>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", marginBottom: 6 }}>{t("filesToCreate")}</div>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
          {preview.files.map((f) => (
            <li key={f.path}>
              <button
                type="button"
                title={f.path}
                aria-pressed={f === current}
                onClick={() => setSelected(f.path)}
                style={{ display: "block", width: "100%", minWidth: 0, textAlign: "left", padding: "5px 9px", borderRadius: 7, cursor: "pointer", border: "1px solid " + (f === current ? "var(--border)" : "transparent"), background: f === current ? "var(--bg-surface)" : "transparent", color: "var(--text-primary, inherit)", overflow: "hidden" }}
              >
                <span className="mono" style={{ display: "block", fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.path.split("/").pop()}</span>
                <span className="mono" style={{ display: "block", fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/") + 1) : "./"}</span>
              </button>
            </li>
          ))}
          {preview.runner.files > 0 && (
            <li style={{ fontSize: 12.5, color: "var(--text-secondary)", padding: "4px 9px" }}>
              <span className="mono">{t("bundledRunner")}</span> · {t("bundledRunnerMeta", { count: preview.runner.files, size })}
            </li>
          )}
        </ul>
        {loading && <div role="status" style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 8 }}>{t("generating")}</div>}
      </div>
      {current && (
        <div style={{ display: "grid", gap: 8, alignContent: "start" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="mono" style={{ fontSize: 13 }}>{current.path}</span>
            {isWorkflow && <Badge>{t("editable")}</Badge>}
            {isWorkflow && edited !== null && (
              <Button kind="ghost" size="sm" onClick={() => onEdit(null)}>
                {t("resetToGenerated")}
              </Button>
            )}
          </div>
          {isWorkflow ? (
            <div role="group" aria-label={current.path}>
              <Textarea mono rows={16} value={edited ?? preview.workflow_generated} onChange={(v) => onEdit(v === preview.workflow_generated ? null : v)} />
            </div>
          ) : (
            <pre className="mono" tabIndex={0} aria-label={current.path} style={{ margin: 0, padding: 12, maxHeight: 360, overflow: "auto", fontSize: 12, background: "var(--bg-surface)", borderRadius: 7, border: "1px solid var(--border)" }}>
              {current.contents}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
