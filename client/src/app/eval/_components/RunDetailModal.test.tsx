import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { makeRun } from "../../../components/eval/eval.fixtures";
import { renderIntl } from "./test-utils";
import { RunDetailModal } from "./RunDetailModal";

const finding = (id: string, title: string) => ({ id, title }) as never;
const base = {
  case_id: "c",
  passed: false,
  error_reason: null,
  expected_count: 1,
  got_count: 0,
  findings: [],
  missed: false,
  dropped: [],
  tokens_in: 0,
  tokens_out: 0,
  cost_usd: 0.01,
  duration_ms: 2500,
};
const snap = (name: string, expectation: "must_find" | "must_not_flag") => ({
  name,
  expectation,
  file: "a.ts",
  start_line: 1,
  end_line: 2,
});
const detail = {
  ...makeRun({ id: "r1" }),
  results: [
    {
      ...base,
      id: "1",
      case_snapshot: snap("case-pass", "must_find"),
      outcome: "pass",
      passed: true,
      got_count: 1,
      findings: [
        { finding: finding("f1", "<b>SQLi</b>"), classification: "match" },
        { finding: finding("f9", "Elsewhere"), classification: "unlabeled" },
        { finding: finding("f8", "Noise"), classification: "false_positive" },
      ],
    },
    {
      ...base,
      id: "2",
      case_snapshot: snap("case-fail", "must_find"),
      outcome: "fail",
      missed: true,
      dropped: [{ finding: finding("f2", "Ghost"), reason: "bad citation" }],
    },
    { ...base, id: "3", expected_count: 0, case_snapshot: snap("case-err", "must_not_flag"), outcome: "error", error_reason: "timeout" },
    { ...base, id: "4", case_snapshot: snap("case-skip", "must_find"), outcome: "skipped", error_reason: "case_cap" },
  ],
};

vi.mock("../../../lib/hooks/evals", () => ({ useEvalRun: () => ({ data: detail }) }));

afterEach(cleanup);

describe("RunDetailModal", () => {
  it("shows each outcome as text with expected/got, findings, drops, errors; titles as plain text", () => {
    renderIntl(<RunDetailModal runId="r1" onClose={() => {}} />);
    for (const o of ["✓ pass", "✗ fail", "! error", "↷ skipped"]) expect(screen.getByText(o)).toBeInTheDocument();
    expect(screen.getByText("expected 1, got 1", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Elsewhere/)).toBeInTheDocument();
    expect(screen.getByText(/Noise/)).toBeInTheDocument();
    expect(screen.getByText(/matched: <b>SQLi<\/b>/)).toBeInTheDocument();
    expect(screen.getByText("missed expected finding")).toBeInTheDocument();
    expect(screen.getByText("Ghost — bad citation")).toBeInTheDocument();
    expect(screen.getByText("Reason: timeout")).toBeInTheDocument();
    expect(screen.getByText("Skipped: case_cap")).toBeInTheDocument();
  });
});
