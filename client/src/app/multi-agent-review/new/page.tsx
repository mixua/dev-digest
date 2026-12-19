"use client";

import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { ConfigureRun } from "./_components/ConfigureRun";

/* Route: /multi-agent-review/new (Configure run). */
export default function ConfigureRunPage() {
  const t = useTranslations("multiAgentReview");
  return (
    <AppShell crumb={[{ label: t("nav.multiAgentReview") }, { label: t("configure.title") }]}>
      <Suspense fallback={null}>
        <ConfigureRun />
      </Suspense>
    </AppShell>
  );
}
