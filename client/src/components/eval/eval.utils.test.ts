import { describe, it, expect } from "vitest";
import { makeRun } from "./eval.fixtures";
import {
  callCount,
  datasetChanged,
  delta,
  fileFromDiff,
  fmtCost,
  fmtPct,
  fullSuiteRuns,
  isOutdated,
  previousComparable,
  promptVersionLabel,
} from "./eval.utils";

describe("eval.utils", () => {
  it("formats n/a, labels and cost", () => {
    expect(fmtPct(null)).toBe("n/a");
    expect(fmtPct(0.875)).toBe("88%");
    expect(promptVersionLabel(7, "a1b2c3d4e5")).toBe("v7 · a1b2c3d");
    expect(fmtCost(null)).toBe("—");
    expect(fmtCost(0.5)).toBe("$0.50");
  });

  it("delta: points for same dataset, null for n/a or changed dataset", () => {
    const older = makeRun({ id: "o" });
    const newer = makeRun({ id: "n", metrics: { ...older.metrics, precision: 0.58 } });
    expect(delta(newer, older, "precision")).toBe(-2);
    expect(delta(newer, makeRun({ id: "x", dataset_version: "ds2" }), "precision")).toBeNull();
    const na = makeRun({ id: "y", metrics: { ...older.metrics, recall: null } });
    expect(delta(na, older, "recall")).toBeNull();
  });

  it("previousComparable skips failed and other-dataset runs; datasetChanged looks at the immediate predecessor", () => {
    const cur = makeRun({ id: "3" });
    const failed = makeRun({ id: "2", status: "failed" });
    const other = makeRun({ id: "1", dataset_version: "ds2" });
    const same = makeRun({ id: "0" });
    const runs = [cur, failed, other, same]; // newest first
    expect(previousComparable(runs, cur)?.id).toBe("0");
    expect(datasetChanged(runs, cur)).toBe(true);
    expect(previousComparable([cur, failed], cur)).toBeNull();
    expect(datasetChanged([cur, same], cur)).toBe(false);
  });
});

describe("eval.utils (amendment 2)", () => {
  it("test_full_suite_only_baseline: single-case runs never act as baseline", () => {
    const full1 = makeRun({ id: "f1", started_at: "2026-01-01T00:00:00Z" });
    const single = makeRun({ id: "s", scope: "single_case", started_at: "2026-01-02T00:00:00Z" });
    const full2 = makeRun({ id: "f2", started_at: "2026-01-03T00:00:00Z" });
    const runs = [full2, single, full1];
    expect(fullSuiteRuns(runs).map((r) => r.id)).toEqual(["f2", "f1"]);
    expect(previousComparable(runs, full2)?.id).toBe("f1");
  });

  it("callCount, isOutdated, fileFromDiff", () => {
    expect([callCount("run_all", 5), callCount("run_row"), callCount("run_skill", 5), callCount("run_case")]).toEqual([
      5, 1, 10, 1,
    ]);
    expect(isOutdated(null, { a: 1 })).toBe(false);
    expect(isOutdated({ a: 1 }, { a: 1 })).toBe(false);
    expect(isOutdated({ a: 1 }, { a: 2 })).toBe(true);
    expect(fileFromDiff("--- a/x.ts\n+++ b/src/x.ts\n@@")).toBe("src/x.ts");
    expect(fileFromDiff("+++ /dev/null")).toBeNull();
    expect(fileFromDiff("garbage")).toBeNull();
  });
});
