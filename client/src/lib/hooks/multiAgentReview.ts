/* hooks/multiAgentReview.ts — multi-agent review runs (start, read, latest, estimates). */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { useFindingAction } from "./reviews";
import type {
  AgentRunEstimate,
  FindingActionKind,
  MultiAgentLatest,
  MultiAgentRunDetail,
  MultiAgentStartResponse,
} from "@devdigest/shared";

/** One multi-run; polls every 3s while any column is still running. */
export function useMultiAgentRun(id: string | null | undefined) {
  return useQuery({
    queryKey: ["multi-agent-run", id],
    queryFn: () => api.get<MultiAgentRunDetail>(`/multi-agent-runs/${id}`),
    enabled: !!id,
    refetchInterval: (query) =>
      (query.state.data?.columns ?? []).some((c) => c.status === "running") ? 3000 : false,
  });
}

export function useStartMultiAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ prId, agentIds }: { prId: string; agentIds: string[] }) =>
      api.post<MultiAgentStartResponse>(`/pulls/${prId}/multi-agent-runs`, { agent_ids: agentIds }),
    onSuccess: (_d, { prId }) => {
      qc.invalidateQueries({ queryKey: ["pr-runs", prId] });
      qc.invalidateQueries({ queryKey: ["pr-active-runs", prId] });
      qc.invalidateQueries({ queryKey: ["reviews", prId] });
      qc.invalidateQueries({ queryKey: ["multi-agent-latest"] });
    },
  });
}

/** Latest multi-run of the workspace (null when none). */
export function useLatestMultiAgentRun() {
  return useQuery({
    queryKey: ["multi-agent-latest"],
    queryFn: () => api.get<MultiAgentLatest>("/multi-agent-runs/latest"),
  });
}

/** Latest multi-run of one PR (null when none). */
export function useLatestMultiAgentRunForPr(prId: string | null | undefined) {
  return useQuery({
    queryKey: ["multi-agent-latest", prId],
    queryFn: () => api.get<MultiAgentLatest>(`/pulls/${prId}/multi-agent-runs/latest`),
    enabled: !!prId,
  });
}

export function useMultiAgentEstimates() {
  return useQuery({
    queryKey: ["multi-agent-estimates"],
    queryFn: () => api.get<AgentRunEstimate[]>("/multi-agent-runs/estimates"),
  });
}

/** Accept/dismiss a finding from the multi-run page; also refreshes the multi-run read. */
export function useMultiAgentFindingAction(multiRunId: string | null | undefined) {
  const qc = useQueryClient();
  const action = useFindingAction();
  return {
    ...action,
    mutate: (
      vars: { findingId: string; action: FindingActionKind; reply?: string; prId?: string },
      opts?: Parameters<typeof action.mutate>[1],
    ) =>
      action.mutate(vars, {
        ...opts,
        onSuccess: (...args) => {
          qc.invalidateQueries({ queryKey: ["multi-agent-run", multiRunId] });
          opts?.onSuccess?.(...args);
        },
      }),
  };
}
