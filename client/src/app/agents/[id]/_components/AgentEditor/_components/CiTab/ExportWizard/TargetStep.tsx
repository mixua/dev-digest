"use client";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { Repo } from "@devdigest/shared";

const OTHERS = [
  ["circle", "circleDesc"],
  ["jenkins", "jenkinsDesc"],
  ["cli", "cliDesc"],
] as const;

const card = (selected: boolean, disabled = false): React.CSSProperties => ({
  display: "flex",
  flexDirection: "column",
  gap: 4,
  padding: 14,
  borderRadius: 10,
  border: `1px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
  background: "var(--bg-surface)",
  opacity: disabled ? 0.55 : 1,
  cursor: disabled ? "not-allowed" : "default",
});

export function TargetStep({
  repos,
  repo,
  onRepo,
}: {
  repos: Repo[];
  repo: string;
  onRepo: (r: string) => void;
}) {
  const t = useTranslations("ci.exportWizard");
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
        <div style={card(true)}>
          <strong>
            {t("targets.gha")} <Badge>{t("recommended")}</Badge>
          </strong>
          <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{t("targets.ghaDesc")}</span>
        </div>
        {OTHERS.map(([k, d]) => (
          <div key={k} role="button" aria-disabled="true" tabIndex={0} style={card(false, true)}>
            <strong>
              {t(`targets.${k}`)} <Badge>{t("comingSoon")}</Badge>
            </strong>
            <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>{t(`targets.${d}`)}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        <label htmlFor="ci-repo" style={{ fontSize: 13, fontWeight: 600 }}>
          {t("repoLabel")}
        </label>
        {repos.length === 0 ? (
          <span role="status" style={{ fontSize: 13, color: "var(--text-muted)" }}>
            {t("connectRepoFirst")}
          </span>
        ) : (
          <select
            id="ci-repo"
            value={repo}
            onChange={(e) => onRepo(e.target.value)}
            style={{ padding: "8px 10px", borderRadius: 7, background: "var(--bg-elevated)", color: "var(--text-primary)", border: "1px solid var(--border-strong)" }}
          >
            {repos.map((r) => (
              <option key={r.id} value={r.full_name}>
                {r.full_name}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}
