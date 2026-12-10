import { describe, it, expect } from "vitest";
import { NAV } from "./nav";
import { activeKeyFor } from "../../components/app-shell/helpers";

describe("NAV", () => {
  it("lists Agents in SKILLS LAB right before Skills", () => {
    const lab = NAV.find((g) => g.section === "SKILLS LAB")!;
    expect(lab.items.map((i) => i.key).slice(0, 2)).toEqual(["agents", "skills"]);
    expect(NAV.find((g) => g.section === "WORKSPACE")!.items.some((i) => i.key === "agents")).toBe(false);
  });

  it("adds Eval Dashboard after Skills and marks it active on /eval pages", () => {
    const lab = NAV.find((g) => g.section === "SKILLS LAB")!;
    expect(lab.items.map((i) => i.key).slice(0, 3)).toEqual(["agents", "skills", "eval"]);
    expect(lab.items.find((i) => i.key === "eval")).toMatchObject({ label: "Eval Dashboard", href: "/eval" });
    expect(activeKeyFor("/eval/x")).toBe("eval");
  });
});
