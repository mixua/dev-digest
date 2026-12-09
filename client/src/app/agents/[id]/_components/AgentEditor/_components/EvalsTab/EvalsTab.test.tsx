import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCaseRecord } from "@devdigest/shared";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import commonMessages from "../../../../../../../../messages/en/common.json";
import { makeRun } from "../../../../../../../components/eval/eval.fixtures";
import { ApiError } from "../../../../../../../lib/api";

const h = vi.hoisted(() => ({
  cases: [] as unknown[],
  runs: [] as unknown[],
  start: vi.fn(),
  update: vi.fn(),
  del: vi.fn(),
  startState: { isPending: false, isError: false, error: null as unknown },
}));

vi.mock("../../../../../../../lib/hooks/evals", () => ({
  useEvalCases: () => ({ data: h.cases, isLoading: false }),
  useEvalRuns: () => ({ data: h.runs }),
  useStartEvalRun: () => ({ mutate: h.start, ...h.startState }),
  useUpdateEvalCase: () => ({ mutate: h.update, isPending: false }),
  useDeleteEvalCase: () => ({ mutate: h.del, isPending: false }),
}));

import { EvalsTab } from "./EvalsTab";

const base = {
  owner_kind: "agent",
  owner_id: "a1",
  input_diff: "+secret",
  input_files: null,
  input_meta: { title: "<b>x</b>" },
  expected_output: [],
  notes: null,
  source_finding_id: null,
  source_pr_id: null,
  created_at: "",
  updated_at: "",
  file: "src/a.ts",
  start_line: 3,
  end_line: 5,
  severity: "high",
  category: "security",
} as const;

function mk(over: Partial<EvalCaseRecord> & { id: string; name: string }): EvalCaseRecord {
  return { ...base, expectation: "must_find", status: "confirmed", latest: null, ...over } as EvalCaseRecord;
}

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: evalMessages, common: commonMessages }}>
      <EvalsTab agentId="a1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.startState = { isPending: false, isError: false, error: null };
  h.runs = [makeRun({ id: "r2" }), makeRun({ id: "r1" })];
  h.cases = [
    mk({ id: "c1", name: "pass-case", latest: { run_id: "r2", outcome: "pass", expected: 1, got: 1 } }),
    mk({ id: "c2", name: "fail-case", latest: { run_id: "r2", outcome: "fail", expected: 1, got: 0 } }),
    mk({ id: "c3", name: "fresh-case" }),
    mk({ id: "c4", name: "capped-case", latest: { run_id: "r2", outcome: "skipped", expected: 1, got: 0 } }),
    mk({ id: "c5", name: "draft-case", status: "draft", expectation: "must_not_flag", severity: null, category: null }),
  ];
});
afterEach(cleanup);

describe("EvalsTab", () => {
  it("shows metrics, status rows with text, caption and badge; run/confirm/delete actions work", () => {
    renderTab();

    expect(screen.getByText("1 / 4 passing")).toBeInTheDocument();
    expect(screen.getByText(/prompt v7/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View full dashboard/ })).toHaveAttribute("href", "/eval/a1");
    for (const s of ["✓ pass", "✗ fail", "· never run", "↷ skipped", "◌ draft"]) {
      expect(screen.getByText(s)).toBeInTheDocument();
    }
    expect(screen.getByText("expected 1 finding, got 0")).toBeInTheDocument();
    expect(screen.getAllByText(/HIGH · security/).length).toBe(4);
    expect(screen.getByText(/empty \[\]/)).toBeInTheDocument();
    expect(screen.getAllByText(/src\/a\.ts:3–5/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Run all evals" }));
    expect(h.start).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(h.update).toHaveBeenCalledWith({ id: "c5", patch: { status: "confirmed" } });

    fireEvent.click(screen.getByRole("button", { name: "Delete pass-case" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByText(/Past run results keep their snapshot/)).toBeInTheDocument();
    fireEvent.click(within(dlg).getByRole("button", { name: "Delete" }));
    expect(h.del).toHaveBeenCalledWith("c1");
  });

  it("disables the run button while a run is running", () => {
    h.runs = [makeRun({ id: "r3", status: "running" }), makeRun({ id: "r2" })];
    renderTab();
    const btn = screen.getByRole("button", { name: "Running…" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
  });

  it("shows start errors and an inline invalid_range error in the edit modal", () => {
    h.startState = { isPending: false, isError: true, error: new ApiError("x", 409, "no_confirmed_cases") };
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("No confirmed cases to run");

    h.update.mockImplementation((_a, opts) => opts.onError(new ApiError("bad", 422, "invalid_range")));
    fireEvent.click(screen.getByRole("button", { name: "Edit fail-case" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByText("+secret")).toBeInTheDocument();
    expect(within(dlg).getByRole("combobox")).toBeDisabled();
    fireEvent.click(within(dlg).getByRole("button", { name: "Save" }));
    expect(within(dlg).getByRole("alert")).toHaveTextContent("Invalid line range");
  });
});
