import { describe, it, expect } from "vitest";
import type { ReviewRecord } from "@devdigest/shared";
import { verdictBannerProps } from "./verdict.utils";

const review = (verdict: string | null, findings: Array<Record<string, unknown>>) =>
  ({ verdict, summary: "s", score: 50, agent_name: "A", findings }) as unknown as ReviewRecord;

describe("verdictBannerProps", () => {
  it("test_verdict_props_blockers", () => {
    const p = verdictBannerProps(
      review("request_changes", [
        { severity: "CRITICAL", dismissed_at: null },
        { severity: "CRITICAL", dismissed_at: "2026-01-01" },
        { severity: "HIGH", dismissed_at: null },
      ]),
    );
    expect(p).toMatchObject({ verdict: "request_changes", findingsCount: 3, blockers: 1, score: 50, agentName: "A" });
    expect(verdictBannerProps(review(null, []))).toBeNull();
  });
});
