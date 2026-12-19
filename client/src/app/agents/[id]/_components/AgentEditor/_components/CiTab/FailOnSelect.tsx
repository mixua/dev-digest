"use client";
import React from "react";
import { useTranslations } from "next-intl";
import { FormField, SelectInput } from "@devdigest/ui";
import type { Agent, CiFailOn } from "@devdigest/shared";
import { useUpdateAgent } from "@/lib/hooks/agents";

const VALUES: CiFailOn[] = ["critical", "warning", "any", "never"];

/** Saves agent.ci_fail_on immediately on change (Q3). */
export function FailOnSelect({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const update = useUpdateAgent();
  const options = VALUES.map((v) => ({ value: v, label: t(`failOnOptions.${v}`) }));
  return (
    <FormField label={t("failOn")} hint={t("failOnHelp")}>
      <SelectInput
        value={agent.ci_fail_on}
        options={options}
        onChange={(v) => update.mutate({ id: agent.id, patch: { ci_fail_on: v as CiFailOn } })}
      />
    </FormField>
  );
}
