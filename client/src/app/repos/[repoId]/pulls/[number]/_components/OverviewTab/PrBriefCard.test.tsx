import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BriefResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/brief.json";
import prReviewMessages from "../../../../../../../../messages/en/prReview.json";
import { ApiError } from "@/lib/api";
import { PrBriefCard } from "./PrBriefCard";

const mocks = vi.hoisted(() => ({ brief: vi.fn(), gen: vi.fn(), mutate: vi.fn(), reviews: vi.fn() }));

vi.mock("@/lib/hooks/brief", () => ({ useBrief: mocks.brief, useGenerateBrief: mocks.gen }));
vi.mock("@/lib/hooks/reviews", () => ({ usePrReviews: mocks.reviews }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/repos/r1/pulls/7",
  useSearchParams: () => new URLSearchParams("tab=overview"),
}));
vi.mock("./IntentCard", () => ({ IntentCard: () => <div>live-intent-card</div> }));
vi.mock("./BlastRadiusCard", () => ({ BlastRadiusCard: () => <div>live-blast-card</div> }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const READY: BriefResponse = {
  status: "ready",
  brief: {
    summary: "Adds a thing.",
    intent: null,
    blast: null,
    risks: {
      risks: [
        { kind: "k", title: "Low one", explanation: "Low why", severity: "low", file_refs: ["a.ts"] },
        { kind: "k", title: "High one", explanation: "High why", severity: "high", file_refs: ["src/b.ts"] },
      ],
    },
    review_focus: [{ file: "src/a b.ts", line: 12, reason: "core change" }],
    history: { history: [] },
    missing: ["blast"],
  },
  meta: {
    head_sha: "abc",
    model: "m",
    tokens_in: 100,
    tokens_out: 50,
    cost_usd: 0.0123,
    generated_at: "2026-01-01",
    stale: true,
  },
};

function renderCard(data: BriefResponse, gen: Record<string, unknown> = {}, reviews: unknown[] = []) {
  mocks.brief.mockReturnValue({ data });
  mocks.reviews.mockReturnValue({ data: reviews });
  mocks.gen.mockReturnValue({ mutate: mocks.mutate, isPending: false, isError: false, ...gen });
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief: messages, prReview: prReviewMessages }}>
      <PrBriefCard prId="1" repoId="r1" repoFullName="acme/app" headSha="abc" changedFiles={["src/a b.ts", "src/b.ts"]} />
    </NextIntlClientProvider>,
  );
}

const rev = (verdict: string, score: number, findings: unknown[]) => ({ verdict, score, summary: "r", agent_name: "Ag", findings });

describe("PrBriefCard", () => {
  it("test_brief_header_shows_latest_verdict", () => {
    const reviews = [
      rev("request_changes", 42, [{ severity: "CRITICAL", dismissed_at: null }, { severity: "LOW", dismissed_at: null }]),
      rev("approve", 99, []),
    ];
    renderCard(READY, {}, reviews);
    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.queryByText("Approve")).not.toBeInTheDocument();
    expect(screen.getByText(/2 findings · 1 blockers/)).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    const verdict = screen.getByText("Request changes");
    const summary = screen.getByText("Adds a thing.");
    expect(verdict.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("test_brief_no_review_no_verdict", () => {
    renderCard(READY, {}, []);
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.queryByText("Approve")).not.toBeInTheDocument();
    expect(screen.queryByText(/findings/)).not.toBeInTheDocument();
    expect(screen.getByText("Adds a thing.")).toBeInTheDocument();
    expect(screen.getByText("High one")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "src/a b.ts:12" })).toBeInTheDocument();
  });

  it("none state shows Generate and keeps live Intent/Blast cards", () => {
    renderCard({ status: "none" });
    expect(screen.getByText("live-intent-card")).toBeInTheDocument();
    expect(screen.getByText("live-blast-card")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate brief" }));
    expect(mocks.mutate).toHaveBeenCalled();
  });

  it("in flight shows skeleton and disables the button", () => {
    renderCard({ status: "none" }, { isPending: true });
    expect(screen.getByRole("status", { name: "Generating brief…" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate brief" })).toBeDisabled();
  });

  it("ready renders summary, cost, stale, risks by severity, focus link, missing, empty history", () => {
    renderCard(READY);
    expect(screen.getByText("Adds a thing.")).toBeInTheDocument();
    expect(screen.getByText("$0.0123 · 100→50")).toBeInTheDocument();
    expect(screen.getByText(/New commits since this brief/)).toBeInTheDocument();
    expect(screen.getByText("live-intent-card")).toBeInTheDocument();
    expect(screen.getByText("live-blast-card")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toContain("High");
    expect(items[0]).toContain("High one");
    expect(items[1]).toContain("Low one");
    const link = screen.getByRole("link", { name: "src/a b.ts:12" });
    expect(link).toHaveAttribute("href", "/repos/r1/pulls/7?tab=diff&file=src%2Fa+b.ts&line=12");
    expect(screen.getByText("Data unavailable: blast radius")).toBeInTheDocument();
    expect(screen.getByText("No prior PRs overlap these files.")).toBeInTheDocument();
  });

  it("risk row toggles explanation with aria-expanded (click and Enter/Space native)", () => {
    renderCard(READY);
    const row = screen.getByRole("button", { name: /High one/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("High why")).not.toBeInTheDocument();
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("High why")).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.queryByText("High why")).not.toBeInTheDocument();
  });

  it("risk ref in diff links to the diff tab without line", () => {
    renderCard(READY);
    const href = screen.getByRole("link", { name: "src/b.ts" }).getAttribute("href")!;
    expect(href).toContain("tab=diff&file=src%2Fb.ts");
    expect(href).not.toContain("line=");
  });

  it("not-in-diff focus item and risk ref show label and GitHub blob link", () => {
    renderCard({
      ...READY,
      brief: { ...READY.brief, review_focus: [{ file: "lib/caller.ts", line: 3, reason: "r" }] },
    } as BriefResponse);
    expect(screen.getAllByText("File not in this PR's diff")).toHaveLength(2);
    const focus = screen.getByRole("link", { name: "lib/caller.ts:3" });
    expect(focus).toHaveAttribute("href", "https://github.com/acme/app/blob/abc/lib/caller.ts");
    expect(focus).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "a.ts" })).toHaveAttribute("href", "https://github.com/acme/app/blob/abc/a.ts");
  });

  it("empty states", () => {
    renderCard({
      ...READY,
      brief: { ...READY.brief, risks: { risks: [] }, review_focus: [] },
    } as BriefResponse);
    expect(screen.getByText("No notable risks flagged.")).toBeInTheDocument();
    expect(screen.getByText("No focus suggested")).toBeInTheDocument();
  });

  it("omits cost when null", () => {
    renderCard({ ...READY, meta: { ...READY.meta, cost_usd: null } } as BriefResponse);
    expect(screen.getByText("100→50")).toBeInTheDocument();
  });

  it("error shows Retry and keeps the previous brief", () => {
    renderCard(READY, { isError: true, error: new ApiError("x", 422, "model_not_configured") });
    expect(screen.getByRole("alert")).toHaveTextContent("No model is configured");
    expect(screen.getByText("Adds a thing.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(mocks.mutate).toHaveBeenCalled();
  });
});
