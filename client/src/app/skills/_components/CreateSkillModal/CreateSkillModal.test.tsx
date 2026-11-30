import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../messages/en/skills.json";

const mutate = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/hooks/skills", () => ({ useCreateSkill: () => ({ mutate, isPending: false }) }));

import { CreateSkillModal } from "./CreateSkillModal";

afterEach(() => {
  cleanup();
  mutate.mockClear();
});

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <CreateSkillModal onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

const fill = (name: string) => {
  const boxes = screen.getAllByRole("textbox");
  fireEvent.change(boxes[0]!, { target: { value: name } });
  fireEvent.change(boxes[1]!, { target: { value: "Flag any untested branch" } });
  fireEvent.change(boxes[2]!, { target: { value: "# Rule" } });
};

describe("Create skill modal", () => {
  it("disables Create for an invalid slug and shows the error", () => {
    setup();
    fill("Bad Name");
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
    expect(screen.getByText(/lowercase letters, digits and dashes only/)).toBeInTheDocument();
  });

  it("posts a manual custom skill", () => {
    setup();
    fill("my-skill");
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toMatchObject({
      name: "my-skill",
      description: "Flag any untested branch",
      type: "custom",
      source: "manual",
      enabled: false,
      body: "# Rule",
    });
  });
});
