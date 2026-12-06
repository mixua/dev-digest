"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Card, SectionLabel, Button, Skeleton, Icon } from "@devdigest/ui";
import { useBlastRadius } from "@/lib/hooks/blast";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { BlastSymbolRow } from "./BlastSymbolRow";
import { blastStats } from "./blast.utils";
import { blast as s } from "./styles";

interface BlastRadiusCardProps {
  prId: string | number;
  repoId: string;
  repoFullName: string | null;
  headSha: string | null | undefined;
}

const STAT_ITEMS = [
  ["Code", "symbols"],
  ["CornerDownRight", "callers"],
  ["Globe", "endpoints"],
  ["Clock", "crons"],
] as const;

export function BlastRadiusCard({ prId, repoId, repoFullName, headSha }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const qc = useQueryClient();
  const { data, isLoading, isError } = useBlastRadius(prId);
  const resync = useResyncRepoIntel(repoId);

  const onResync = () =>
    resync.mutate(undefined, {
      onSuccess: () => qc.invalidateQueries({ queryKey: ["blast", prId] }),
    });

  const stats = data ? blastStats(data) : null;

  return (
    <Card pad style={{ marginBottom: 0 }} aria-busy={isLoading}>
      <SectionLabel icon="Zap">{t("sectionLabel")}</SectionLabel>

      {isLoading && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Skeleton height={16} width="80%" />
          <Skeleton height={14} width="60%" />
          <Skeleton height={14} width="70%" />
        </div>
      )}

      {isError && !isLoading && <p role="alert" style={s.muted}>{t("error")}</p>}

      {!isLoading && !isError && data && stats && (
        <>
          {data.degraded && (
            <div role="status" style={s.banner}>
              <Icon.AlertTriangle size={14} aria-hidden="true" />
              <span>
                <strong>{t("degraded.label")}.</strong>{" "}
                {data.degraded_reason ? t(`degraded.reason.${data.degraded_reason}`) : null}
              </span>
              <Button kind="ghost" size="sm" icon="RefreshCw" loading={resync.isPending} onClick={onResync}>
                {t("resync")}
              </Button>
            </div>
          )}

          <div style={s.stats}>
            {STAT_ITEMS.map(([icon, key], i) => {
              const I = Icon[icon];
              return (
                <React.Fragment key={key}>
                  {i > 0 && <span aria-hidden="true">·</span>}
                  <span style={s.stat}>
                    <I size={13} aria-hidden="true" />
                    {stats[key]} {t(`stat.${key}`)}
                  </span>
                </React.Fragment>
              );
            })}
          </div>

          {stats.callers === 0 && (
            <p style={s.muted}>{t("noDownstream", { count: data.changed_symbols.length })}</p>
          )}
          {data.downstream.length > 0 && (
            <ul style={s.rows}>
              {data.downstream.map((d, i) => (
                <BlastSymbolRow
                  key={`${d.symbol}|${i}`}
                  impact={d}
                  repoFullName={repoFullName}
                  headSha={headSha}
                  hideEmpty={stats.callers === 0}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
