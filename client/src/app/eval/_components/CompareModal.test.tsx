import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { makeRun } from "../../../components/eval/eval.fixtures";
import { renderIntl } from "./test-utils";
import { CompareModal } from "./CompareModal";

const cfg = makeRun({ id: "x" }).agent_config!;
const byId: Record<string, ReturnType<typeof makeRun>> = {
  o: makeRun({ id: "o", started_at: "2026-01-01T00:00:00Z", agent_config: { ...cfg, system_prompt: "a\nb\nc" } }),
  n: makeRun({
    id: "n",
    started_at: "2026-01-02T00:00:00Z",
    metrics: { recall: 0.9, precision: 0.6, citation_accuracy: 1, invalid_citations: 0, unlabeled: 0 },
    agent_config: { ...cfg, system_prompt: "a\nB\nc", model: "gpt-5", skills: [{ name: "sql", content_hash: "h" }] },
  }),
  d: makeRun({ id: "d", started_at: "2026-01-03T00:00:00Z", dataset_version: "ds2bbbbbbbb", agent_config: cfg }),
};

vi.mock("../../../lib/hooks/evals", () => ({ useEvalRun: (id: string) => ({ data: byId[id] }) }));

afterEach(cleanup);

describe("CompareModal", () => {
  it("orders older → newer, shows deltas, a one-line prompt diff and config changes", () => {
    renderIntl(<CompareModal runIds={["n", "o"]} onClose={() => {}} />);
    expect(screen.getByText("+10 pts")).toBeInTheDocument();
    expect(screen.getByText("+ B")).toBeInTheDocument();
    expect(screen.getByText("− b")).toBeInTheDocument();
    expect(screen.getByText("Skill added: sql")).toBeInTheDocument();
    expect(screen.getByText(/Model: gpt-4.1 → gpt-5/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("warns on different dataset versions and says unchanged for identical prompts", () => {
    renderIntl(<CompareModal runIds={["n", "d"]} onClose={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Different dataset versions/);
    cleanup();
    renderIntl(<CompareModal runIds={["d", "d"]} onClose={() => {}} />);
    expect(screen.getByText("System prompt unchanged")).toBeInTheDocument();
  });
});
