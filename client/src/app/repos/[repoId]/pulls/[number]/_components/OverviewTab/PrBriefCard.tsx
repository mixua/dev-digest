"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Card, SectionLabel, Button, Skeleton } from "@devdigest/ui";
import type { PrBrief, RiskSeverity } from "@devdigest/shared";
import { useBrief, useGenerateBrief } from "@/lib/hooks/brief";
import { ApiError } from "@/lib/api";
import { IntentCard } from "./IntentCard";
import { BlastRadiusCard } from "./BlastRadiusCard";
import { s, brief as b } from "./styles";

interface PrBriefCardProps {
  prId: string;
  repoId: string;
  repoFullName: string | null;
  headSha: string | null | undefined;
}

const SEVERITY_ORDER: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };
const SEVERITY_COLOR: Record<RiskSeverity, string> = {
  high: "var(--crit)",
  medium: "var(--warn)",
  low: "var(--text-muted)",
};

function focusHref(pathname: string, params: URLSearchParams | null, file: string, line: number) {
  const q = new URLSearchParams(params?.toString() ?? "");
  q.set("tab", "diff");
  q.set("file", file);
  q.set("line", String(line));
  return `${pathname}?${q.toString()}`;
}

function errorKey(err: unknown): "modelNotConfigured" | "rateLimited" | "error" {
  if (err instanceof ApiError) {
    if (err.code === "model_not_configured") return "modelNotConfigured";
    if (err.status === 429) return "rateLimited";
  }
  return "error";
}

function RiskAreas({ risks }: { risks: PrBrief["risks"]["risks"] }) {
  const t = useTranslations("brief");
  const sorted = [...risks].sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity]);
  return (
    <Card pad style={{ marginBottom: 0 }}>
      <SectionLabel icon="AlertTriangle">{t("riskAreas")}</SectionLabel>
      {sorted.length === 0 ? (
        <p style={b.muted}>{t("noRisks")}</p>
      ) : (
        <ul style={b.list}>
          {sorted.map((r, i) => (
            <li key={i}>
              <span style={{ ...b.sev, color: SEVERITY_COLOR[r.severity] }}>
                <span aria-hidden="true">●</span> {t(`severity.${r.severity}`)}
              </span>{" "}
              <span>{r.title}</span>
              {r.file_refs.length > 0 && <div style={b.refs}>{r.file_refs.join(", ")}</div>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ReviewFocus({ items }: { items: PrBrief["review_focus"] }) {
  const t = useTranslations("brief");
  const pathname = usePathname();
  const params = useSearchParams();
  if (items.length === 0) {
    return (
      <section>
        <SectionLabel icon="Target">{t("reviewFocusTitle")}</SectionLabel>
        <p style={b.muted}>{t("noFocus")}</p>
      </section>
    );
  }
  return (
    <section>
      <SectionLabel icon="Target">{t("reviewFocus", { count: items.length })}</SectionLabel>
      <ul style={b.list}>
        {items.map((f, i) => (
          <li key={i}>
            <Link href={focusHref(pathname, params, f.file, f.line)} style={b.mono}>
              {f.file}:{f.line}
            </Link>{" "}
            <span style={b.muted}>{f.reason}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PrBriefCard({ prId, repoId, repoFullName, headSha }: PrBriefCardProps) {
  const t = useTranslations("brief");
  const { data } = useBrief(prId);
  const gen = useGenerateBrief(prId);
  const ready = data?.status === "ready" ? data : null;
  const pending = gen.isPending;

  const action = (
    <Button
      kind={ready ? "ghost" : "primary"}
      size="sm"
      icon={ready ? "RefreshCw" : undefined}
      disabled={pending}
      aria-busy={pending}
      aria-label={ready ? t("regenerate") : t("generate")}
      onClick={() => gen.mutate()}
    >
      {ready ? undefined : t("generate")}
    </Button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <Card pad style={{ marginBottom: 0 }}>
        <SectionLabel
          icon="FileText"
          right={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {ready?.meta.stale && <span style={b.muted}>{t("stale")}</span>}
              {action}
            </span>
          }
        >
          {t("title")}
        </SectionLabel>

        {pending && (
          <div role="status" aria-label={t("generating")} style={b.list}>
            <Skeleton height={16} width="85%" />
            <Skeleton height={14} width="60%" />
          </div>
        )}

        {gen.isError && !pending && (
          <div role="alert" style={b.banner}>
            <span>{t(errorKey(gen.error))}</span>
            <Button kind="ghost" size="sm" onClick={() => gen.mutate()}>
              {t("retry")}
            </Button>
          </div>
        )}

        {ready && !pending && (
          <div style={b.list}>
            <p style={b.summary}>{ready.brief.summary}</p>
            <div style={b.muted}>
              {ready.meta.cost_usd == null
                ? t("tokens", { tokensIn: ready.meta.tokens_in, tokensOut: ready.meta.tokens_out })
                : t("cost", {
                    cost: `$${ready.meta.cost_usd.toFixed(4)}`,
                    tokensIn: ready.meta.tokens_in,
                    tokensOut: ready.meta.tokens_out,
                  })}
            </div>
          </div>
        )}
      </Card>

      <div style={s.grid}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <IntentCard prId={prId} />
          {ready && <RiskAreas risks={ready.brief.risks.risks} />}
        </div>
        <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
      </div>

      {ready && (
        <>
          <ReviewFocus items={ready.brief.review_focus} />
          {ready.brief.missing.length > 0 && (
            <p style={b.muted}>
              {t("missing", {
                items: ready.brief.missing.map((m) => t(`missingItem.${m}`)).join(", "),
              })}
            </p>
          )}
          {ready.brief.history.history.length === 0 && <p style={b.muted}>{t("noHistory")}</p>}
        </>
      )}
    </div>
  );
}
