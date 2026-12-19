"use client";
import React, { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Agent, CiInstallation } from "@devdigest/shared";
import { useAgentCiRuns, useCiInstallations, useCiRefresh } from "@/lib/hooks/ci";
import { CiRunsTable } from "@/app/ci/_components/CiRunsTable";
import { ExportWizard } from "./ExportWizard";
import { FailOnSelect } from "./FailOnSelect";
import { InstallationRow } from "./InstallationRow";

export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const { data: installs = [] } = useCiInstallations(agent.id);
  const { data: runs = [] } = useAgentCiRuns(agent.id);
  const { mutate: refresh } = useCiRefresh();
  const [wizard, setWizard] = useState<{ open: boolean; from?: CiInstallation }>({ open: false });

  // Refresh once on mount (AC-5); ref guards StrictMode double-invoke.
  const refreshed = useRef(false);
  useEffect(() => {
    if (refreshed.current) return;
    refreshed.current = true;
    refresh();
  }, [refresh]);

  const active = installs.filter((i) => i.status === "active").length;
  const open = (from?: CiInstallation) => setWizard({ open: true, from });
  const initial = wizard.from && { repo: wizard.from.repo, triggers: wizard.from.triggers, post_as: wizard.from.post_as };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <h2 style={{ margin: 0 }}>{t("title")}</h2>
        <span>{t("activeIn", { count: active })}</span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <Button disabled={installs.length === 0} onClick={() => open(installs[0])}>{t("updateConfig")}</Button>
          <Button onClick={() => open()}>{t("addToCi")}</Button>
        </span>
      </header>
      <FailOnSelect agent={agent} />
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {installs.map((i) => (
          <InstallationRow key={i.id} inst={i} onUpdate={() => open(i)} />
        ))}
      </ul>
      <div><Button onClick={() => open()}>+ {t("addRepository")}</Button></div>
      <section>
        <h3>{t("runsHeading")}</h3>
        <CiRunsTable runs={runs} hideAgent />
      </section>
      <ExportWizard agent={agent} open={wizard.open} onClose={() => setWizard({ open: false })} initial={initial} />
    </div>
  );
}
