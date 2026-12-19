import { useReducer } from "react";
import type { Agent, CiExport, CiFailOn, CiPostAs, CiTrigger } from "@devdigest/shared";
import { DEFAULT_TRIGGERS } from "./constants";

export interface WizardInitial {
  repo?: string;
  triggers?: CiTrigger[];
  post_as?: CiPostAs;
}

export interface WizardState {
  step: number;
  repo: string;
  triggers: CiTrigger[];
  postAs: CiPostAs;
  ciFailOn: CiFailOn; // wizard-only (Q1) — never written to the agent
  action: "open_pr" | "files";
  editedWorkflow: string | null;
  result: CiExport | null;
}

export function useExportWizard(agent: Agent, initial?: WizardInitial) {
  return useReducer(
    (s: WizardState, patch: Partial<WizardState>): WizardState => ({ ...s, ...patch }),
    undefined,
    (): WizardState => ({
      step: 0,
      repo: initial?.repo ?? "",
      triggers: initial?.triggers ?? DEFAULT_TRIGGERS,
      postAs: initial?.post_as ?? "github_review",
      ciFailOn: agent.ci_fail_on,
      action: "open_pr",
      editedWorkflow: null,
      result: null,
    }),
  );
}
