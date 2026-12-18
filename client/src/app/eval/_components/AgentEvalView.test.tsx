import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { makeRun } from "../../../components/eval/eval.fixtures";
import { renderIntl } from "./test-utils";
import { AgentEvalView } from "./AgentEvalView";

const cfg = makeRun({ id: "x" }).agent_config!;
const runs = [
  makeRun({
    id: "r3",
    started_at: "2026-01-03T00:00:00Z",
    metrics: { recall: 0.8, precision: 0.58, citation_accuracy: 1, invalid_citations: 0, unlabeled: 0 },
  }),
  makeRun({ id: "r2", started_at: "2026-01-02T00:00:00Z", agent_config: { ...cfg, agent_version: 6 } }),
  makeRun({ id: "r1", started_at: "2026-01-01T00:00:00Z" }),
];
const mutate = vi.fn();

vi.mock("../../../lib/hooks/evals", () => ({
  useEvalRuns: () => ({ data: runs }),
  useEvalAgents: () => ({
    data: [
      { agent_id: "a1", name: "Sec", model: "gpt-4.1", cases_total: 5, confirmed_total: 4, runs_total: 3, latest_run: runs[0] },
    ],
  }),
  useStartEvalRun: () => ({ mutate, isPending: false, isError: false }),
  useEvalRun: () => ({ data: undefined }),
}));

afterEach(cleanup);

describe("AgentEvalView", () => {
  it("shows summary, regression banner, run action; Compare only enabled with exactly two selected", async () => {
    // fireEvent: user-event is not installed
    renderIntl(<AgentEvalView agentId="a1" />);
    expect(screen.getByText("3 runs on the 4-case gold set")).toBeInTheDocument();
    expect(screen.getByText("Precision dipped 2 pts on v7 vs v6")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run eval" }));
    expect(mutate).toHaveBeenCalled();

    const compare = screen.getByRole("button", { name: "Compare" });
    const boxes = screen.getAllByRole("checkbox");
    expect(compare).toBeDisabled();
    fireEvent.click(boxes[0]!);
    expect(compare).toBeDisabled();
    fireEvent.click(boxes[1]!);
    expect(compare).toBeEnabled();
    fireEvent.click(boxes[2]!);
    expect(compare).toBeDisabled();
    fireEvent.click(boxes[2]!);
    fireEvent.click(compare);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
