"use client";

import { useTranslations } from "next-intl";
import type { MultiAgentColumn } from "@devdigest/shared";

/** Failed / cancelled column body: status as text + reason (AC-29). */
export function AgentStatusNote({ col }: { col: MultiAgentColumn }) {
  const t = useTranslations("multiAgentReview");
  return (
    <div role="status" style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
      <div style={{ fontWeight: 600, color: "var(--crit)", marginBottom: 4 }}>
        {t(`results.status.${col.status as "failed" | "cancelled"}`)}
      </div>
      <div>{col.error || t("results.noDetail")}</div>
    </div>
  );
}
