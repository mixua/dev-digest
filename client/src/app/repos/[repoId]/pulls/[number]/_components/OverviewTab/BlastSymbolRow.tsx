"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import { blast as s } from "./styles";

interface BlastSymbolRowProps {
  /** Skip the per-row empty text when the card already shows the aggregate one. */
  hideEmpty?: boolean;
  impact: DownstreamImpact;
  repoFullName: string | null;
  headSha: string | null | undefined;
}

export function BlastSymbolRow({ impact, repoFullName, headSha, hideEmpty }: BlastSymbolRowProps) {
  const t = useTranslations("blast");
  const [open, setOpen] = useState(true);
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <li>
      <div style={s.rowHead}>
        <button
          type="button"
          style={s.chevron}
          aria-expanded={open}
          aria-label={t(open ? "collapse" : "expand", { symbol: impact.symbol })}
          onClick={() => setOpen((o) => !o)}
        >
          <Chevron size={14} aria-hidden="true" />
        </button>
        <Icon.Code size={14} style={{ color: "var(--accent)" }} aria-hidden="true" />
        <span className="mono">{impact.symbol}</span>
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </div>
      {open && (
        <>
          {impact.callers.length === 0 ? (
            hideEmpty ? null : <p style={{ ...s.muted, margin: "6px 0 0 22px" }}>{t("noCallers")}</p>
          ) : (
            <ul style={s.callers}>
              {impact.callers.map((c) => {
                const label = `${c.file}:${c.line}`;
                return (
                  <li key={`${c.name}|${label}`} style={s.caller}>
                    <Icon.CornerDownRight size={12} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                    {repoFullName && headSha ? (
                      <a
                        className="mono"
                        style={s.link}
                        href={githubBlobUrl(repoFullName, headSha, c.file, c.line)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {label}
                      </a>
                    ) : (
                      <span className="mono">{label}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {(impact.endpoints_affected.length > 0 || impact.crons_affected.length > 0) && (
            <div style={s.chips}>
              {impact.endpoints_affected.map((e) => (
                <Badge key={`e:${e}`} mono icon="Globe" color="var(--info)" bg="var(--info-bg)">
                  {e}
                </Badge>
              ))}
              {impact.crons_affected.map((c) => (
                <Badge key={`c:${c}`} mono icon="Clock" color="var(--warn)" bg="var(--warn-bg)">
                  {c}
                </Badge>
              ))}
            </div>
          )}
        </>
      )}
    </li>
  );
}
