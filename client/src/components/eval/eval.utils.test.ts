import { describe, it, expect } from "vitest";
import { makeRun } from "./eval.fixtures";
import {
  datasetChanged,
  delta,
  fmtCost,
  fmtPct,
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
