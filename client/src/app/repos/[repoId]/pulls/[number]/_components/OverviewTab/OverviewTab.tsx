"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { s } from "./styles";
import { PrBriefCard } from "./PrBriefCard";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
  headSha: string | null | undefined;
  changedFiles: string[];
}

export function OverviewTab({ prBody, prId, repoId, repoFullName, headSha, changedFiles }: OverviewTabProps) {
  const t = useTranslations("prReview");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {prId && (
        <PrBriefCard prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} changedFiles={changedFiles} />
      )}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overview.descriptionLabel")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
