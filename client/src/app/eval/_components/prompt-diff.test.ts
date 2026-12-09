import { describe, it, expect } from "vitest";
import { diffLines } from "./prompt-diff";

describe("diffLines", () => {
  it("marks one removed and one added line, keeps the rest", () => {
    expect(diffLines("a\nb\nc", "a\nB\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "B" },
      { kind: "same", text: "c" },
    ]);
  });
  it("identical text has no add/del; empty old side is all adds", () => {
    expect(diffLines("x\ny", "x\ny").every((l) => l.kind === "same")).toBe(true);
    expect(diffLines("", "x").filter((l) => l.kind === "add")).toHaveLength(1);
  });
});
