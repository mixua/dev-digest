"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState } from "@devdigest/ui";
import { PageContainer } from "../../../../components/page-shell";
import { useCiRuns, useCiRefresh } from "../../../../lib/hooks/ci";
import { CiRunsTable } from "../CiRunsTable";

const POLL_MS = 60_000;

export function CiRunsView() {
  const t = useTranslations("ci.runs");
  const runs = useCiRuns();
  const refresh = useCiRefresh();
  const mutate = useRef(refresh.mutate);
  mutate.current = refresh.mutate;

  // refresh on mount, then every 60 s while the tab is visible
  useEffect(() => {
    mutate.current();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") mutate.current();
    }, POLL_MS);
    return () => clearInterval(id);
  }, []);

  const result = refresh.data;
  const rejected = result?.rejected ?? [];
  const reasons = rejected.map((x) => `${x.run_id}: ${x.reason}`).join("\n");

  return (
    <PageContainer
      title={t("title")}
      subtitle={t("subtitle")}
      actions={
        <>
          <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{t("autoRefresh")}</span>
          <Button size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
            {refresh.isPending ? t("refreshing") : t("refresh")}
          </Button>
        </>
      }
    >
      {result?.degraded && (
        <div role="status" style={{ padding: "8px 12px", marginBottom: 12, border: "1px solid var(--crit)", borderRadius: 6, fontSize: 13 }}>
          {t("degradedBanner", { message: result.message ?? "" })}
        </div>
      )}
      {rejected.length > 0 && (
        <div title={reasons} style={{ marginBottom: 12, fontSize: 13, color: "var(--crit)" }}>
          {t("rejected", { count: rejected.length })}
        </div>
      )}
      {runs.isLoading ? null : runs.isError ? (
        <div role="alert" style={{ color: "var(--crit)" }}>{runs.error.message}</div>
      ) : runs.data && runs.data.length > 0 ? (
        <CiRunsTable runs={runs.data} />
      ) : (
        <div>
          <EmptyState title={t("emptyTitle")} body={t("emptyBody")} />
          <div style={{ textAlign: "center" }}>
            <Link href="/agents">{t("setupCta")}</Link>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
