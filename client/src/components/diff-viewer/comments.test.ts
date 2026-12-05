import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import { partitionFindings, worstSeverity } from "./comments";

const f = (id: string, start_line: number, severity = "SUGGESTION") =>
  ({ id, start_line, severity }) as unknown as FindingRecord;

describe("partitionFindings", () => {
  it("splits in-patch vs out-of-patch, and treats no rendered lines as all outside", () => {
    const { byKey, outside } = partitionFindings([f("a", 5), f("b", 5), f("c", 99)], new Set(["RIGHT:5"]));
    expect(byKey.get("RIGHT:5")?.map((x) => x.id)).toEqual(["a", "b"]);
    expect(outside.map((x) => x.id)).toEqual(["c"]);
    expect(partitionFindings([f("a", 5)], new Set()).outside).toHaveLength(1);
  });
  it("picks worst severity", () => {
    expect(worstSeverity([f("a", 1, "SUGGESTION"), f("b", 1, "CRITICAL"), f("c", 1, "WARNING")])).toBe("CRITICAL");
  });
});
