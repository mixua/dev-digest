/* hooks/evals.ts — React Query hooks for the eval pipeline (cases, suite runs, dashboard). */
"use client";

import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  CreateEvalCaseBody,
  CreateEvalCaseResponse,
  EvalAgentSummaryList,
  EvalCaseList,
  EvalCasePreview,
  EvalOk,
  EvalRunList,
  EvalSuiteRunDetail,
  StartEvalRunResponse,
  UpdateEvalCaseBody,
} from "@devdigest/shared";

const POLL_MS = 2000;

export function useEvalCasePreview(findingId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["eval-case-preview", findingId],
    queryFn: () => api.get<EvalCasePreview>(`/findings/${findingId}/eval-case/preview`),
    enabled: !!findingId && enabled,
    retry: false,
  });
}

export function useCreateEvalCase(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { findingId: string; body: CreateEvalCaseBody }) =>
      api.post<CreateEvalCaseResponse>(`/findings/${input.findingId}/eval-case`, input.body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reviews", prId] });
      qc.invalidateQueries({ queryKey: ["eval-cases"] });
    },
  });
}

export function useEvalCases(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-cases", agentId],
    queryFn: async () => (await api.get<EvalCaseList>(`/agents/${agentId}/eval-cases`)).cases,
    enabled: !!agentId,
  });
}

export function useUpdateEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; patch: UpdateEvalCaseBody }) =>
      api.patch<unknown>(`/eval-cases/${input.id}`, input.patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["eval-cases"] }),
  });
}

export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<EvalOk>(`/eval-cases/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["eval-cases"] });
      qc.invalidateQueries({ queryKey: ["reviews"] });
    },
  });
}

/** Suite runs of one agent, newest first; polls while any is running. */
export function useEvalRuns(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["eval-runs", agentId],
    queryFn: async () => (await api.get<EvalRunList>(`/agents/${agentId}/eval-runs`)).runs,
    enabled: !!agentId,
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "running") ? POLL_MS : false),
  });
}

export function useStartEvalRun(agentId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<StartEvalRunResponse>(`/agents/${agentId}/eval-runs`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["eval-runs", agentId] });
      qc.invalidateQueries({ queryKey: ["eval-recent"] });
      qc.invalidateQueries({ queryKey: ["eval-agents"] });
    },
  });
}

/** Run + per-case results; polls while running, refreshes lists once when it finishes. */
export function useEvalRun(runId: string | null | undefined) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["eval-run", runId],
    queryFn: () => api.get<EvalSuiteRunDetail>(`/eval-runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (q) => (q.state.data?.status === "running" ? POLL_MS : false),
  });
  const status = query.data?.status;
  const agentId = query.data?.agent_id;
  const prev = useRef<string | undefined>(undefined);
  useEffect(() => {
    // invalidate only on the running -> terminal transition
    if (prev.current === "running" && status && status !== "running") {
      qc.invalidateQueries({ queryKey: ["eval-cases"] });
      qc.invalidateQueries({ queryKey: ["eval-runs", agentId] });
      qc.invalidateQueries({ queryKey: ["eval-recent"] });
      qc.invalidateQueries({ queryKey: ["eval-agents"] });
    }
    prev.current = status;
  }, [status, agentId, qc]);
  return query;
}

export function useRecentEvalRuns(limit = 20) {
  return useQuery({
    queryKey: ["eval-recent", limit],
    queryFn: async () => (await api.get<EvalRunList>(`/eval-runs?limit=${limit}`)).runs,
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "running") ? POLL_MS : false),
  });
}

export function useEvalAgents() {
  return useQuery({
    queryKey: ["eval-agents"],
    queryFn: async () => (await api.get<EvalAgentSummaryList>("/eval-agents")).agents,
  });
}
