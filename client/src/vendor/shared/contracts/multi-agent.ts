import { z } from 'zod';
import { Severity, Verdict } from './findings.js';
import { FindingRecord } from './review-api.js';

export const MultiAgentStartRequest = z.object({
  agent_ids: z.array(z.string().uuid()).min(1).max(10)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'agent_ids must be distinct' }),
}).strict();
export type MultiAgentStartRequest = z.infer<typeof MultiAgentStartRequest>;

export const MultiAgentStartResponse = z.object({
  id: z.string(), pr_id: z.string(),
  runs: z.array(z.object({ run_id: z.string(), agent_id: z.string(), agent_name: z.string() })),
});
export type MultiAgentStartResponse = z.infer<typeof MultiAgentStartResponse>;

export const MultiAgentRunStatus = z.enum(['running', 'done', 'failed', 'cancelled']);
export type MultiAgentRunStatus = z.infer<typeof MultiAgentRunStatus>;

export const MultiAgentColumn = z.object({
  run_id: z.string(), agent_id: z.string().nullable(), agent_name: z.string(),
  status: MultiAgentRunStatus, error: z.string().nullable(),
  verdict: Verdict.nullable(), score: z.number().int().nullable(), summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(), cost_usd: z.number().nullable(),
  tokens_in: z.number().int().nullable(), tokens_out: z.number().int().nullable(),
  findings: z.array(FindingRecord),
});
export type MultiAgentColumn = z.infer<typeof MultiAgentColumn>;

export const FindingGroupMember = z.object({
  finding_id: z.string(), run_id: z.string(), agent_id: z.string().nullable(), agent_name: z.string(),
  severity: Severity, title: z.string(), start_line: z.number().int(), end_line: z.number().int(),
});
export type FindingGroupMember = z.infer<typeof FindingGroupMember>;

export const GroupTakeVerdict = z.union([Severity, z.enum(['did_not_flag', 'failed', 'pending'])]);
export type GroupTakeVerdict = z.infer<typeof GroupTakeVerdict>;

export const GroupTake = z.object({ run_id: z.string(), agent_name: z.string(), verdict: GroupTakeVerdict });
export type GroupTake = z.infer<typeof GroupTake>;

export const FindingGroup = z.object({
  id: z.string(), file: z.string(), line: z.number().int(), title: z.string(), is_conflict: z.boolean(),
  members: z.array(FindingGroupMember), takes: z.array(GroupTake),
});
export type FindingGroup = z.infer<typeof FindingGroup>;

export const MultiAgentRunDetail = z.object({
  id: z.string(), pr_id: z.string(), pr_number: z.number().int(), pr_title: z.string(),
  repo_id: z.string(), repo_full_name: z.string(), head_sha: z.string().nullable(), ran_at: z.string(),
  agent_count: z.number().int(), total_duration_ms: z.number().int().nullable(), total_cost_usd: z.number().nullable(),
  columns: z.array(MultiAgentColumn), groups: z.array(FindingGroup),
});
export type MultiAgentRunDetail = z.infer<typeof MultiAgentRunDetail>;

export const MultiAgentLatest = z.object({ id: z.string(), pr_id: z.string(), pr_number: z.number().int(), repo_id: z.string() }).nullable();
export type MultiAgentLatest = z.infer<typeof MultiAgentLatest>;

export const AgentRunEstimate = z.object({
  agent_id: z.string(), avg_duration_ms: z.number().nullable(), avg_cost_usd: z.number().nullable(), sample_size: z.number().int(),
});
export type AgentRunEstimate = z.infer<typeof AgentRunEstimate>;
