import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BlastRadius } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/blast.json";
import { BlastRadiusCard } from "./BlastRadiusCard";

const mocks = vi.hoisted(() => ({
  blast: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock("@/lib/hooks/blast", () => ({ useBlastRadius: mocks.blast }));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useResyncRepoIntel: () => ({ mutate: mocks.mutate, isPending: false }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const DATA: BlastRadius = {
  changed_symbols: [
    { name: "handler", file: "src/a.ts", kind: "function" },
    { name: "lonely", file: "src/b.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "handler",
      callers: [{ name: "main", file: "src/api/index.ts", line: 23 }],
      endpoints_affected: ["GET /pulls"],
      crons_affected: ["nightly-sync"],
    },
    { symbol: "lonely", callers: [], endpoints_affected: [], crons_affected: [] },
  ],
  summary: "",
};

function renderCard(data: BlastRadius) {
  mocks.blast.mockReturnValue({ data, isLoading: false, isError: false });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
        <BlastRadiusCard prId="1" repoId="r1" repoFullName="acme/app" headSha="abc123" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("BlastRadiusCard", () => {
  it("renders stats, linked callers, chips, empty symbol and collapses", () => {
    renderCard(DATA);

    expect(screen.getByText(/2 symbols/)).toBeInTheDocument();
    expect(screen.getByText(/1 callers/)).toBeInTheDocument();
    expect(screen.getByText(/1 endpoints/)).toBeInTheDocument();
    expect(screen.getByText(/1 cron\/jobs/)).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "src/api/index.ts:23" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/app/blob/abc123/src/api/index.ts#L23");
    expect(link).toHaveAttribute("target", "_blank");

    expect(screen.getByText("GET /pulls")).toBeInTheDocument();
    expect(screen.getByText("nightly-sync")).toBeInTheDocument();
    expect(screen.getByText("No downstream callers found.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse callers of handler" }));
    expect(screen.queryByRole("link", { name: "src/api/index.ts:23" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand callers of handler" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("shows the degraded banner and resyncs on click", () => {
    renderCard({ ...DATA, degraded: true, degraded_reason: "index_partial" });

    expect(screen.getByRole("status")).toHaveTextContent(messages.degraded.reason.index_partial);
    fireEvent.click(screen.getByRole("button", { name: /resync index/i }));
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });
});
