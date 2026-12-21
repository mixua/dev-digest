"use client";

import { useTranslations } from "next-intl";
import { AppShell } from "../../components/app-shell";
import { CiRunsView } from "./_components/CiRunsView";

/* Route: /ci (CI Runs). */
export default function CiPage() {
  const t = useTranslations("ci.runs");
  return (
    <AppShell crumb={[{ label: t("title") }]}>
      <CiRunsView />
    </AppShell>
  );
}
