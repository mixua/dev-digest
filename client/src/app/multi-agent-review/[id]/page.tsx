"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell";
import { MultiAgentResults } from "./_components/MultiAgentResults";

/* Route: /multi-agent-review/[id] (Multi-Agent Review results). */
export default function MultiAgentReviewPage() {
  const t = useTranslations("multiAgentReview");
  const { id } = useParams<{ id: string }>();
  return (
    <AppShell crumb={[{ label: t("results.title") }]}>
      <MultiAgentResults id={id} />
    </AppShell>
  );
}
