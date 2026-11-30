import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import skills from "../../../../../messages/en/skills.json";
import common from "../../../../../messages/en/common.json";

const del = vi.fn();
vi.mock("../../../../lib/hooks/skills", () => ({ useDeleteSkill: () => ({ mutate: del, isPending: false }) }));

import { SkillCard } from "./SkillCard";

afterEach(() => {
  cleanup();
  del.mockClear();
});

const SKILL = {
  id: "s1",
  name: "api-rubric",
  description: "Flag breaking changes",
  type: "rubric",
  source: "manual",
  body: "x",
  enabled: true,
  version: 3,
  agent_count: 2,
} as unknown as Skill;

function setup(skill: Skill) {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills, common }}>
      <SkillCard skill={skill} />
    </NextIntlClientProvider>,
  );
}

describe("SkillCard", () => {
  it("shows version and agent count", () => {
    setup(SKILL);
    expect(screen.getByText("v3")).toBeInTheDocument();
    expect(screen.getByText("2 agents")).toBeInTheDocument();
  });

  it("pluralises one agent and defaults to zero", () => {
    setup({ ...SKILL, agent_count: 1 } as unknown as Skill);
    expect(screen.getByText("1 agent")).toBeInTheDocument();
    cleanup();
    setup({ ...SKILL, agent_count: undefined } as unknown as Skill);
    expect(screen.getByText("0 agents")).toBeInTheDocument();
  });

  it("deletes only after confirming in the dialog", () => {
    setup(SKILL);
    fireEvent.click(screen.getByRole("button", { name: "Delete skill" }));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(del).toHaveBeenCalledWith("s1");
  });
});
