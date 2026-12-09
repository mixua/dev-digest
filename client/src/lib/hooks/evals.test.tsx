import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { makeRun } from "../../components/eval/eval.fixtures";
import { api } from "../api";
import { useEvalRun } from "./evals";

vi.mock("../api", () => ({ api: { get: vi.fn() } }));

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { spy, wrapper };
}

describe("useEvalRun", () => {
  beforeEach(() => vi.mocked(api.get).mockReset());

  it("does not invalidate when a finished run is (re)fetched", async () => {
    vi.mocked(api.get).mockResolvedValue(makeRun({ id: "r", status: "completed" }));
    const { spy, wrapper } = setup();
    const { result } = renderHook(() => useEvalRun("r"), { wrapper });
    await waitFor(() => expect(result.current.data?.status).toBe("completed"));
    await result.current.refetch();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(spy).not.toHaveBeenCalled();
  });

  it("invalidates the lists exactly once on running -> completed", async () => {
    vi.mocked(api.get).mockResolvedValueOnce(makeRun({ id: "r", status: "running" }));
    vi.mocked(api.get).mockResolvedValue(makeRun({ id: "r", status: "completed" }));
    const { spy, wrapper } = setup();
    const { result } = renderHook(() => useEvalRun("r"), { wrapper });
    await waitFor(() => expect(result.current.data?.status).toBe("running"));
    await result.current.refetch();
    await waitFor(() => expect(result.current.data?.status).toBe("completed"));
    await result.current.refetch();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(3));
    expect(spy).toHaveBeenCalledTimes(4);
  });
});
