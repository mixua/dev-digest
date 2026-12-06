/* hooks/brief.ts — React Query hooks for a PR's Why + Risk Brief. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { BriefResponse } from "@devdigest/shared";

export function useBrief(prId: string | number | null | undefined) {
  return useQuery({
    queryKey: ["brief", prId],
    queryFn: () => api.get<BriefResponse>(`/pulls/${prId}/brief`),
    enabled: prId != null,
  });
}

// On error the cached brief is untouched, so the previous one stays visible.
export function useGenerateBrief(prId: string | number | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<BriefResponse>(`/pulls/${prId}/brief`),
    onSuccess: (data) => qc.setQueryData(["brief", prId], data),
  });
}
