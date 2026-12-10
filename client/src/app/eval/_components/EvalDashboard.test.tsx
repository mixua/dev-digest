import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { makeRun } from "../../../components/eval/eval.fixtures";
import { renderIntl } from "./test-utils";
import { EvalDashboard } from "./EvalDashboard";

const runs = [
  makeRun({ id: "r2", agent_id: "a2", agent_name: "Perf", model: "gpt-4o", started_at: "2026-01-03T00:00:00Z" }),
  makeRun({ id: "r1", agent_name: "Sec", started_at: "2026-01-02T00:00:00Z" }),
];
const agents = [
  { agent_id: "a1", name: "Sec", model: "gpt-4.1", cases_total: 4, confirmed_total: 4, runs_total: 1, latest_run: runs[1] },
  { agent_id: "a2", name: "Perf", model: "gpt-4o", cases_total: 2, confirmed_total: 2, runs_total: 3, latest_run: null },
];

vi.mock("../../../lib/hooks/evals", () => ({
  useEvalAgents: () => ({ data: agents }),
  useRecentEvalRuns: () => ({ data: runs }),
  useEvalSkills: () => ({ data: [] }),
  useEvalRun: () => ({ data: undefined, isLoading: true }),
}));

afterEach(cleanup);

describe("EvalDashboard", () => {
  it("lists both agents and the recent runs with model, prompt, dataset and cost", async () => {
    // opens run detail on click
    renderIntl(<EvalDashboard />);
    expect(screen.getByText("Sec", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("never run")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByText("gpt-4o")).toBeInTheDocument();
    expect(within(table).getAllByText("v7 · a1b2c3d")).toHaveLength(2);
    expect(within(table).getAllByText("ds1aaaa")).toHaveLength(2);
    expect(within(table).getAllByText("$0.0123")).toHaveLength(2);
    fireEvent.click(within(table).getAllByRole("button")[0]!);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
