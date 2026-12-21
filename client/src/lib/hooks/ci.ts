/* hooks/ci.ts — React Query hooks for Export-to-CI (preview, export, installations, runs, refresh).
   Errors surface as ApiError (status + server `code`) so the wizard can map codes. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  CiExport,
  CiExportInputBody,
  CiInstallation,
  CiPreview,
  CiPreviewInputBody,
  CiRefreshResult,
  CiRun,
} from "@devdigest/shared";

export function useCiPreview(agentId: string) {
  return useMutation({
    mutationFn: (input: CiPreviewInputBody) =>
      api.post<CiPreview>(`/agents/${agentId}/ci/preview`, input),
  });
}

export function useExportCi(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) =>
      api.post<CiExport>(`/agents/${agentId}/export-ci`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci-installations", agentId] });
      qc.invalidateQueries({ queryKey: ["ci-runs", "agent", agentId] });
    },
  });
}

export function useCiInstallations(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["ci-installations", agentId],
    queryFn: () => api.get<CiInstallation[]>(`/agents/${agentId}/ci-installations`),
    enabled: !!agentId,
  });
}

export function useAgentCiRuns(agentId: string | null | undefined) {
  return useQuery({
    queryKey: ["ci-runs", "agent", agentId],
    queryFn: () => api.get<CiRun[]>(`/agents/${agentId}/ci-runs`),
    enabled: !!agentId,
  });
}

export function useCiRuns() {
  return useQuery({
    queryKey: ["ci-runs", "all"],
    queryFn: () => api.get<CiRun[]>("/ci/runs"),
  });
}

export function useCiRefresh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<CiRefreshResult>("/ci/refresh"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ci-runs"] });
      qc.invalidateQueries({ queryKey: ["ci-installations"] });
    },
  });
}
