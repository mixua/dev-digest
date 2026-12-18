import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import { CaseEditorModal } from "./CaseEditorModal";
import { DryRunResult } from "./DryRunResult";
import { CallCountHint } from "./CallCountHint";
import type { EvalDryRunResult } from "@devdigest/shared";

afterEach(cleanup);

const wrap = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );

const FINDING = (id: string, title: string) =>
  ({ id, title, severity: "WARNING", rationale: "r" }) as unknown as EvalDryRunResult["findings"][number]["finding"];

const RESULT: EvalDryRunResult = {
  outcome: "fail",
  passed: false,
  expected: 1,
  got: 2,
  findings: [{ finding: FINDING("f1", "<b>Leak</b>"), classification: "false_positive" }],
  dropped: [{ finding: FINDING("f2", "Nit"), reason: "line not in diff" }],
  tokens_in: 12345,
  tokens_out: 67,
  cost_usd: null,
  duration_ms: 1500,
  model: "gpt-4.1",
  calls: 1,
};

const DIFF = "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n+x";

function fill() {
  fireEvent.change(screen.getByPlaceholderText("stripe-key-leak"), { target: { value: "case1" } });
  fireEvent.change(screen.getByPlaceholderText(/--- a\/src\/config/), { target: { value: DIFF } });
  const nums = screen.getAllByRole("textbox").filter((e) => e.className.includes("mono") || true);
  // start/end are the two inputs after the diff textarea and name; locate by order of single-line mono inputs
  return nums;
}

function setRange(start: string, end: string) {
  const inputs = Array.from(document.querySelectorAll("input")).filter((i) => i.className.includes("mono"));
  fireEvent.change(inputs[0]!, { target: { value: start } });
  fireEvent.change(inputs[1]!, { target: { value: end } });
}

function renderEditor(over: Partial<React.ComponentProps<typeof CaseEditorModal>> = {}) {
  const props = {
    owner: { kind: "agent" as const, id: "a1" },
    onClose: vi.fn(),
    onDryRun: vi.fn().mockResolvedValue(RESULT),
    onSave: vi.fn().mockResolvedValue({}),
    ...over,
  };
  wrap(<CaseEditorModal {...props} />);
  return props;
}

describe("CaseEditorModal", () => {
  it("test_editor_fields_and_file_from_diff + test_buttons_order_cancel_runcase_save", () => {
    renderEditor();
    fill();
    expect(screen.getByText("src/a.ts")).toBeInTheDocument();
    const labels = screen
      .getAllByRole("button")
      .map((b) => b.textContent)
      .filter((x) => ["Cancel", "Run case", "Save"].includes(x ?? ""));
    expect(labels).toEqual(["Cancel", "Run case", "Save"]);
  });

  it("test_pending_disables_runcase_and_save + test_outdated_after_edit", async () => {
    let resolve!: (r: EvalDryRunResult) => void;
    const onDryRun = vi.fn().mockReturnValue(new Promise<EvalDryRunResult>((r) => (resolve = r)));
    renderEditor({ onDryRun });
    fill();
    setRange("1", "2");
    fireEvent.click(screen.getByRole("button", { name: "Run case" }));
    const running = await screen.findByRole("button", { name: "Running…" });
    expect(running).toBeDisabled();
    expect(running).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    resolve(RESULT);
    expect(await screen.findByText(/expected 1, got 2/)).toBeInTheDocument();
    expect(screen.getByText("<b>Leak</b> — false positive")).toBeInTheDocument();
    expect(screen.queryByText("outdated — inputs changed")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("stripe-key-leak"), { target: { value: "case2" } });
    expect(screen.getByText("outdated — inputs changed")).toBeInTheDocument();
  });

  it("test_invalid_diff_message: maps 422 code and keeps the form", async () => {
    const onSave = vi.fn().mockRejectedValue({ code: "invalid_diff" });
    const props = renderEditor({ onSave });
    fill();
    setRange("1", "1");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/exactly one file/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe("DryRunResult / CallCountHint", () => {
  it("test_dry_run_result_fields_cost_dash", () => {
    wrap(<DryRunResult result={RESULT} />);
    expect(screen.getByText("✗ fail")).toBeInTheDocument();
    expect(screen.getByText("Nit — line not in diff")).toBeInTheDocument();
    expect(screen.getByText("12,345 in / 67 out tokens")).toBeInTheDocument();
    expect(screen.getByText("Cost —")).toBeInTheDocument();
    expect(screen.getByText("1.5s")).toBeInTheDocument();
  });

  it("test_call_count_hint_values", () => {
    wrap(<CallCountHint count={1} />);
    expect(screen.getByText("1 model call")).toBeInTheDocument();
    cleanup();
    wrap(<CallCountHint count={6} />);
    expect(screen.getByText("6 model calls")).toBeInTheDocument();
  });
});
