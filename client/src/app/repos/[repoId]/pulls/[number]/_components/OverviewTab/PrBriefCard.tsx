"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Card, SectionLabel, Button, Skeleton } from "@devdigest/ui";
import type { PrBrief, RiskSeverity } from "@devdigest/shared";
import { useBrief, useGenerateBrief } from "@/lib/hooks/brief";
import { usePrReviews } from "@/lib/hooks/reviews";
import { ApiError } from "@/lib/api";
import { VerdictBanner } from "../VerdictBanner";
import { verdictBannerProps } from "../VerdictBanner/verdict.utils";
import { IntentCard } from "./IntentCard";
import { BlastRadiusCard } from "./BlastRadiusCard";
import { s, brief as b } from "./styles";

interface PrBriefCardProps {
  prId: string;
  repoId: string;
  repoFullName: string | null;
  headSha: string | null | undefined;
  changedFiles: string[];
}

const SEVERITY_ORDER: Record<RiskSeverity, number> = { high: 0, medium: 1, low: 2 };
const SEVERITY_COLOR: Record<RiskSeverity, string> = {
  high: "var(--crit)",
  medium: "var(--warn)",
  low: "var(--text-muted)",
};

const USD = new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

interface RefCtx {
  pathname: string;
  params: URLSearchParams | null;
  inDiff: Set<string>;
  repoFullName: string | null;
  headSha: string | null | undefined;
}

function useRefCtx(changedFiles: string[], repoFullName: string | null, headSha: string | null | undefined): RefCtx {
  const pathname = usePathname();
  const params = useSearchParams();
  const inDiff = React.useMemo(() => new Set(changedFiles), [changedFiles]);
  return { pathname, params, inDiff, repoFullName, headSha };
}

function diffHref(pathname: string, params: URLSearchParams | null, file: string, line?: number) {
  const q = new URLSearchParams(params?.toString() ?? "");
  q.set("tab", "diff");
  q.set("file", file);
  q.delete("line");
  if (line != null) q.set("line", String(line));
  return `${pathname}?${q.toString()}`;
}

function blobHref(repoFullName: string | null, headSha: string | null | undefined, path: string) {
  if (!repoFullName || !headSha) return null;
  return `https://github.com/${repoFullName}/blob/${headSha}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** File ref: diff link when in the PR, else a "not in diff" label + GitHub blob link. */
function FileRef({ file, line, ctx }: { file: string; line?: number; ctx: RefCtx }) {
  const t = useTranslations("brief");
  const text = line != null ? `${file}:${line}` : file;
  if (ctx.inDiff.has(file)) {
    return (
      <Link href={diffHref(ctx.pathname, ctx.params, file, line)} style={b.mono}>
        {text}
      </Link>
    );
  }
  const href = blobHref(ctx.repoFullName, ctx.headSha, file);
  return (
    <span>
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" style={b.mono}>
          {text}
        </a>
      ) : (
        <span style={b.mono}>{text}</span>
      )}{" "}
      <span style={b.muted}>{t("notInDiff")}</span>
    </span>
  );
}

function RiskRow({ risk, ctx }: { risk: PrBrief["risks"]["risks"][number]; ctx: RefCtx }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={b.riskBtn}>
        <span style={{ ...b.sev, color: SEVERITY_COLOR[risk.severity] }}>
          <span aria-hidden="true">●</span> {t(`severity.${risk.severity}`)}
        </span>{" "}
        <span>{risk.title}</span>
      </button>
      {open && risk.explanation && <p style={b.muted}>{risk.explanation}</p>}
      {risk.file_refs.length > 0 && (
        <div style={b.refs}>
          {risk.file_refs.map((f) => (
            <div key={f}>
              <FileRef file={f} ctx={ctx} />
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

function errorKey(err: unknown): "modelNotConfigured" | "rateLimited" | "error" {
  if (err instanceof ApiError) {
    if (err.code === "model_not_configured") return "modelNotConfigured";
    if (err.status === 429) return "rateLimited";
  }
  return "error";
}

function RiskAreas({ risks, ctx }: { risks: PrBrief["risks"]["risks"]; ctx: RefCtx }) {
  const t = useTranslations("brief");
  const sorted = [...risks].sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity]);
  return (
    <Card pad style={{ marginBottom: 0 }}>
      <SectionLabel icon="AlertTriangle">{t("riskAreas")}</SectionLabel>
      {sorted.length === 0 ? (
        <p style={b.muted}>{t("noRisks")}</p>
      ) : (
        <ul style={b.list}>
          {sorted.map((r) => (
            <RiskRow key={`${r.severity}:${r.title}`} risk={r} ctx={ctx} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ReviewFocus({ items, ctx }: { items: PrBrief["review_focus"]; ctx: RefCtx }) {
  const t = useTranslations("brief");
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
        {items.map((f) => (
          <li key={`${f.file}:${f.line}`}>
            <FileRef file={f.file} line={f.line} ctx={ctx} />{" "}
            <span style={b.muted}>{f.reason}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PrBriefCard({ prId, repoId, repoFullName, headSha, changedFiles }: PrBriefCardProps) {
  const t = useTranslations("brief");
  const ctx = useRefCtx(changedFiles, repoFullName, headSha);
  const { data } = useBrief(prId);
  const gen = useGenerateBrief(prId);
  const { data: reviews } = usePrReviews(prId);
  const latest = reviews?.find((r) => r.verdict);
  const verdictProps = latest ? verdictBannerProps(latest) : null;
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
            {verdictProps && <VerdictBanner {...verdictProps} />}
            <p style={b.summary}>{ready.brief.summary}</p>
            <div style={b.muted}>
              {ready.meta.cost_usd == null
                ? t("tokens", { tokensIn: ready.meta.tokens_in, tokensOut: ready.meta.tokens_out })
                : t("cost", {
                    cost: USD.format(ready.meta.cost_usd),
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
          {ready && <RiskAreas risks={ready.brief.risks.risks} ctx={ctx} />}
        </div>
        <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />
      </div>

      {ready && (
        <>
          <ReviewFocus items={ready.brief.review_focus} ctx={ctx} />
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
