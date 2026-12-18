"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "../../../components/app-shell";
import { AgentEvalView } from "../_components/AgentEvalView";

/* Route: /eval/:agentId (one agent's eval view). */
export default function AgentEvalPage() {
  const { agentId } = useParams<{ agentId: string }>();
  const t = useTranslations("eval.page");
  return (
    <AppShell
      crumb={[
        { label: t("crumbSkillsLab") },
        { label: t("crumbEvalDashboard"), href: "/eval" },
        { label: t("crumbEvals") },
      ]}
    >
      <AgentEvalView agentId={agentId} />
    </AppShell>
  );
}
