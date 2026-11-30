import { describe, it, expect } from "vitest";
import { NAV } from "./nav";

describe("NAV", () => {
  it("lists Agents in SKILLS LAB right before Skills", () => {
    const lab = NAV.find((g) => g.section === "SKILLS LAB")!;
    expect(lab.items.map((i) => i.key).slice(0, 2)).toEqual(["agents", "skills"]);
    expect(NAV.find((g) => g.section === "WORKSPACE")!.items.some((i) => i.key === "agents")).toBe(false);
  });
});
