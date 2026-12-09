"use client";

import { useTranslations } from "next-intl";
import { AppShell } from "../../components/app-shell";
import { EvalDashboard } from "./_components/EvalDashboard";

/* Route: /eval (Eval Dashboard). */
export default function EvalPage() {
  const t = useTranslations("eval.page");
  return (
    <AppShell crumb={[{ label: t("crumbSkillsLab") }, { label: t("crumbEvalDashboard") }]}>
      <EvalDashboard />
    </AppShell>
  );
}
