import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";

const smart = vi.hoisted(() => ({
  groups: [
    { role: "core", files: [{ path: "src/a.ts", additions: 1, deletions: 0, finding_lines: [1], finding_ids: ["f1"] }] },
    { role: "tests", files: [{ path: "test/a.test.ts", additions: 1, deletions: 0, finding_lines: [], finding_ids: [] }] },
    { role: "boilerplate", files: [{ path: "pnpm-lock.yaml", additions: 1, deletions: 0, finding_lines: [], finding_ids: [] }] },
  ],
  split_suggestion: { too_big: false, total_lines: 3, proposed_splits: [] },
}));
const finding = vi.hoisted(() => ({
  id: "f1", severity: "CRITICAL", category: "bug", title: "Bad thing", file: "src/a.ts",
  start_line: 1, end_line: 1, rationale: "r", suggestion: null, confidence: 0.9, kind: "finding",
  trifecta_components: null, evidence: null, review_id: "r1", accepted_at: null, dismissed_at: null,
}));

vi.mock("@/lib/hooks/reviews", () => ({
  usePrComments: () => ({ data: [] }),
  useCreatePrComment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useSmartDiff: () => ({ data: smart }),
  usePrReviews: () => ({ data: [{ id: "r1", findings: [finding] }] }),
  useFindingAction: () => ({ isPending: false, mutate: vi.fn() }),
}));

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params }));

import { DiffTab } from "./DiffTab";

afterEach(() => {
  cleanup();
  nav.params = new URLSearchParams();
});

const patch = "@@ -0,0 +1 @@\n+x";
// GitHub order: lock, test, src
const files = ["pnpm-lock.yaml", "test/a.test.ts", "src/a.ts"].map((path) => ({
  path, additions: 1, deletions: 0, status: "modified", patch,
}));

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <DiffTab prId="pr1" files={files as any} />
    </NextIntlClientProvider>,
  );
}

describe("DiffTab smart diff", () => {
  it("groups in role order, collapses boilerplate, shows finding count, falls back to Original", () => {
    renderTab();
    const headers = screen.getAllByRole("button", { expanded: undefined }).filter((b) => b.hasAttribute("aria-expanded"));
    expect(headers.map((h) => h.textContent)).toEqual([
      expect.stringContaining("Core logic"),
      expect.stringContaining("Tests"),
      expect.stringContaining("Boilerplate"),
    ]);
    expect(headers[0]!).toHaveTextContent("1 file");
    expect(headers[0]!).toHaveTextContent("● 1");
    expect(headers[1]!).not.toHaveTextContent("●");
    expect(screen.getByText("src/a.ts")).toBeInTheDocument();
    expect(screen.queryByText("pnpm-lock.yaml")).not.toBeInTheDocument();
    fireEvent.click(headers[2]!);
    expect(screen.getByText("pnpm-lock.yaml")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Original" }));
    expect(screen.queryByText("Core logic")).not.toBeInTheDocument();
    const paths = screen.getAllByText(/\.(ts|yaml)$/).map((e) => e.textContent);
    expect(paths).toEqual(["pnpm-lock.yaml", "test/a.test.ts", "src/a.ts"]);
  });

  it("deep-link expands a file inside a collapsed group and scrolls to the line", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    nav.params = new URLSearchParams("tab=diff&file=pnpm-lock.yaml&line=1");
    renderTab();
    expect(screen.getByText("pnpm-lock.yaml")).toBeInTheDocument();
    expect(document.getElementById("diff-line-pnpm-lock.yaml-1")).toHaveAttribute("data-line", "1");
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
  });
});
