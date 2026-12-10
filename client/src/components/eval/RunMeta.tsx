"use client";

import { useTranslations } from "next-intl";
import type { EvalSuiteRun } from "@devdigest/shared";
import { fmtCost, promptVersionLabel, shortHash } from "./eval.utils";

/** Model · prompt version · short dataset version · cost (AC-39). */
export function RunMeta({ run }: { run: EvalSuiteRun }) {
  const t = useTranslations("eval.run");
  const cfg = run.agent_config;
  return (
    <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
      {t("meta", {
        model: run.model,
        prompt: cfg ? promptVersionLabel(cfg.agent_version, cfg.prompt_version) : "—",
        dataset: shortHash(run.dataset_version),
        cost: fmtCost(run.cost_usd),
      })}
    </span>
  );
}
