import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/eval.json";
import { makeRun } from "../../../../../../../components/eval/eval.fixtures";
import { SkillEvalsTab } from "./SkillEvalsTab";
import { SkillCompareModal } from "./SkillCompareModal";

const m = (r: number) => ({ recall: r, precision: 0.5, citation_accuracy: 1, invalid_citations: 0, unlabeled: 0 });
const arm = (r: number) => ({ metrics: m(r), passed: 2, total: 4, tokens_in: 0, tokens_out: 0, cost_usd: 0.01 });
const skillCfg = (body: string) => ({
  baseline_prompt_hash: "h",
  baseline_prompt: "p",
  provider: "openai",
  model: "gpt-4.1",
  skill: { name: "sql", version: 1, content_hash: "c", body },
});
const mk = (id: string, at: string, body: string, scope: "all" | "single_case" = "all") =>
  makeRun({
    id,
    owner_kind: "skill",
    agent_id: null,
    skill_id: "s1",
    skill_name: "sql",
    scope,
    started_at: at,
    agent_config: null,
    skill_config: skillCfg(body),
    arms: { control: arm(0.5), treatment: arm(0.8), delta: { recall: 30, precision: 0, citation_accuracy: null } },
  });
const runs = [mk("n", "2026-01-02T00:00:00Z", "a\nB"), mk("o", "2026-01-01T00:00:00Z", "a\nb")];
const mutate = vi.fn();
const cases = [
  {
    id: "c1", name: "leak", status: "confirmed", expectation: "must_find", file: "a.ts", start_line: 1, end_line: 2,
    severity: null, category: null, latest: null, origin: "manual", input_diff: "d",
  },
];

vi.mock("../../../../../../../lib/hooks/evals", () => ({
  useSkillEvalCases: () => ({ data: cases }),
  useSkillEvalRuns: () => ({ data: runs }),
  useStartSkillRun: () => ({ mutate, isPending: false, isError: false }),
  useUpdateEvalCase: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteEvalCase: () => ({ mutate: vi.fn() }),
  useSkillDryRun: () => ({ mutateAsync: vi.fn() }),
  useCreateManualCase: () => ({ mutateAsync: vi.fn() }),
}));

const wrap = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe("SkillEvalsTab", () => {
  it("shows cases, actions, arms + delta and call-count hint; compare diffs the skill body", () => {
    wrap(<SkillEvalsTab skillId="s1" />);
    expect(screen.getByText("leak")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New eval case" })).toBeInTheDocument();
    expect(screen.getByText("2 model calls")).toBeInTheDocument();
    expect(screen.getAllByText("+30 pts").length).toBeGreaterThan(0);
    expect(screen.getByText("Treatment")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run skill evals" }));
    expect(mutate).toHaveBeenCalled();
    cleanup();

    wrap(<SkillCompareModal runs={[runs[0]!, runs[1]!]} onClose={() => {}} />);
    expect(screen.getByText("+ B")).toBeInTheDocument();
    expect(screen.getByText("− b")).toBeInTheDocument();
  });
});
