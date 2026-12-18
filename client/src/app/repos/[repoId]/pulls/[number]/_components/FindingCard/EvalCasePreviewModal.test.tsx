import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import { EvalCasePreviewModal } from "./EvalCasePreviewModal";

const mutate = vi.fn();
const dryMutate = vi.fn();
let dryState: Record<string, unknown> = { isPending: false, isError: false };
let previewState: Record<string, unknown> = {};
vi.mock("@/lib/hooks/evals", () => ({
  useEvalCasePreview: () => previewState,
  useFindingDryRun: () => ({ mutate: dryMutate, ...dryState }),
  useCreateEvalCase: () => ({ mutate, isPending: false, isError: false }),
}));
vi.mock("@/lib/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

afterEach(() => {
  cleanup();
  mutate.mockReset();
  dryMutate.mockReset();
  dryState = { isPending: false, isError: false };
});

const PREVIEW = {
  name: "security src/a.ts:3",
  expectation: "must_find",
  file: "src/a.ts",
  start_line: 3,
  end_line: 5,
  severity: "HIGH",
  category: "security",
  title: "t",
  notes: null,
  input_diff: "+<img src=x onerror=alert(1)>",
  input_meta: { repo_full_name: "o/r", pr_number: 7, title: "<b>PR</b>", author: "a", description: null },
  agent_id: "ag",
  agent_name: "A",
  source_finding_id: "f1",
};

function ui() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
      <EvalCasePreviewModal findingId="f1" prId="p1" onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("EvalCasePreviewModal", () => {
  it("loading state, then renders untrusted text as plain text and saves edited values", () => {
    previewState = { isLoading: true };
    const { unmount } = ui();
    expect(screen.getByText("Loading preview…")).toBeInTheDocument();
    unmount();

    previewState = { data: PREVIEW, isLoading: false, isError: false };
    ui();
    expect(screen.getByText("+<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(mutate).toHaveBeenCalledWith(
      { findingId: "f1", body: { name: PREVIEW.name, start_line: 3, end_line: 5, notes: "" } },
      expect.anything(),
    );
  });

  it("dismissed preview reads Save as draft; error code maps to message", () => {
    previewState = { data: { ...PREVIEW, expectation: "must_not_flag" }, isLoading: false, isError: false };
    const { unmount } = ui();
    expect(screen.getByRole("button", { name: "Save as draft" })).toBeInTheDocument();
    unmount();
    previewState = { isLoading: false, isError: true, error: { code: "diff_unavailable" } };
    ui();
    expect(screen.getByRole("alert")).toHaveTextContent("The PR diff is unavailable");
  });

  it("footer order, Run case shows result inline and marks it outdated after an edit", () => {
    previewState = { data: PREVIEW, isLoading: false, isError: false };
    const result = {
      outcome: "pass", passed: true, expected: 1, got: 1, findings: [], dropped: [],
      tokens_in: 1, tokens_out: 1, cost_usd: null, duration_ms: 100, model: "m", calls: 1,
    };
    dryMutate.mockImplementation((_b, o) => o.onSuccess(result));
    ui();
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels.slice(-3)).toEqual(["Cancel", "Run case", "Save"]);
    expect(screen.getByText("1 model call")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run case" }));
    expect(dryMutate).toHaveBeenCalledWith({ name: PREVIEW.name, start_line: 3, end_line: 5 }, expect.anything());
    expect(screen.getByRole("region", { name: "Dry-run result" })).toBeInTheDocument();
    expect(screen.queryByText(/outdated/i)).toBeNull();
    fireEvent.change(screen.getAllByRole("textbox")[0]!, { target: { value: "edited" } });
    expect(screen.getByText(/outdated/i)).toBeInTheDocument();
  });

  it("pending dry-run disables Run case and Save", () => {
    previewState = { data: PREVIEW, isLoading: false, isError: false };
    dryState = { isPending: true, isError: false };
    ui();
    expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});
