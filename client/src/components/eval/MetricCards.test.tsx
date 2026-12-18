import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/eval.json";
import { MetricCards } from "./MetricCards";
import { makeRun } from "./eval.fixtures";

afterEach(cleanup);

function renderCards(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("MetricCards", () => {
  it("shows ▲ with text on same dataset, n/a without delta, and the dataset-changed note", () => {
    const older = makeRun({ id: "o" });
    const run = makeRun({
      id: "n",
      metrics: { recall: 0.9, precision: null, citation_accuracy: 1, invalid_citations: 2, unlabeled: 1 },
    });
    renderCards(<MetricCards run={run} baseline={older} />);
    expect(screen.getByText(/▲ up 10 pts/)).toBeInTheDocument();
    expect(screen.getByText("n/a")).toBeInTheDocument();
    expect(screen.getByText("3/4")).toBeInTheDocument();
    expect(screen.getByText("grounding pass rate")).toBeInTheDocument();
    expect(screen.queryByText(/dataset changed/)).not.toBeInTheDocument();
    cleanup();

    renderCards(
      <MetricCards run={run} baseline={makeRun({ id: "x", dataset_version: "ds2" })} datasetChanged />,
    );
    expect(screen.queryByText(/▲|▼/)).not.toBeInTheDocument();
    expect(screen.getByText(/dataset changed/)).toBeInTheDocument();
  });
});
