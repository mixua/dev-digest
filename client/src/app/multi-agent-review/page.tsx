"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { useLatestMultiAgentRun } from "@/lib/hooks/multiAgentReview";

/* Route: /multi-agent-review (sidebar entry) — redirects to the latest run or Configure. Never starts a run. */
export default function MultiAgentReviewEntryPage() {
  const t = useTranslations("multiAgentReview");
  const router = useRouter();
  const { data, isSuccess, isError } = useLatestMultiAgentRun();

  useEffect(() => {
    if (isSuccess) router.replace(data ? `/multi-agent-review/${data.id}` : "/multi-agent-review/new");
    else if (isError) router.replace("/multi-agent-review/new");
  }, [isSuccess, isError, data, router]);

  return (
    <AppShell crumb={[{ label: t("nav.multiAgentReview") }]}>
      <div style={{ padding: 28, color: "var(--text-muted)", fontSize: 13 }}>{t("results.loading")}</div>
    </AppShell>
  );
}
