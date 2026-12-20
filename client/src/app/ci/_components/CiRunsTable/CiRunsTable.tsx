/* CiRunsTable — CI runs list; also reused by the agent CI tab with `hideAgent`.
   Every artifact-derived string is rendered as plain text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import { relativeTime } from "../../../repos/[repoId]/pulls/helpers";
import { githubPrUrl } from "../../../../lib/github-urls";

const cell: React.CSSProperties = { padding: "8px 10px", textAlign: "left", whiteSpace: "nowrap" };
const link = { color: "var(--text)", textDecoration: "underline" } as const;
const VERDICT_COLOR = { passed: "var(--ok)", blocked: "var(--crit)", failed: "var(--crit)" } as const;

function fmtCost(c: number | null): string {
  return c == null ? "—" : `$${c.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

function fmtDuration(r: CiRun): string {
  const s = r.duration_s ?? (r.duration_ms != null ? r.duration_ms / 1000 : null);
  return s == null ? "—" : `${s.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}s`;
}

function fmtFindings(r: CiRun): string {
  if (r.critical == null && r.warning == null && r.suggestion == null) return "—";
  return `${r.critical ?? 0} / ${r.warning ?? 0} / ${r.suggestion ?? 0}`;
}

export function CiRunsTable({ runs, hideAgent = false }: { runs: CiRun[]; hideAgent?: boolean }) {
  const t = useTranslations("ci.runs");
  const heads = [
    t("table.time"),
    t("table.repository"),
    t("table.pullRequest"),
    t("table.commit"),
    ...(hideAgent ? [] : [t("table.agent")]),
    t("table.verdict"),
    t("table.findings"),
    t("table.cost"),
    t("table.duration"),
    t("table.job"),
  ];
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "var(--text-muted)", borderBottom: "1px solid var(--border)" }}>
            {heads.map((h) => (
              <th key={h} scope="col" style={{ ...cell, fontWeight: 500 }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={cell}>{relativeTime(r.ran_at)}</td>
              <td style={cell}>{r.repo ?? "—"}</td>
              <td style={cell}>
                {r.repo && r.pr_number != null ? (
                  <a href={githubPrUrl(r.repo, r.pr_number)} target="_blank" rel="noopener noreferrer" style={link}>
                    #{r.pr_number}
                  </a>
                ) : (
                  "—"
                )}
              </td>
              <td style={{ ...cell, fontFamily: "monospace" }}>{r.commit_sha ? r.commit_sha.slice(0, 7) : "—"}</td>
              {!hideAgent && <td style={cell}>{r.agent ?? "—"}</td>}
              <td style={cell}>
                {r.verdict ? (
                  <span style={{ color: VERDICT_COLOR[r.verdict], fontWeight: 600 }}>{t(`verdict.${r.verdict}`)}</span>
                ) : (
                  "—"
                )}
              </td>
              <td style={cell}>{fmtFindings(r)}</td>
              <td style={cell}>{fmtCost(r.cost_usd)}</td>
              <td style={cell}>{fmtDuration(r)}</td>
              <td style={cell}>
                {r.github_url?.startsWith("https://github.com/") ? (
                  <a href={r.github_url} target="_blank" rel="noopener noreferrer" style={link}>
                    {t("viewInActions")}
                  </a>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
