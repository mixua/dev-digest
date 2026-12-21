import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  timestamp,
  doublePrecision,
  index,
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { agents } from './agents';
import { pullRequests } from './pulls';
import { ciInstallations } from './ci';

// ============================================================ Observability

export const agentRuns = pgTable(
  'agent_runs',
  {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
  prId: uuid('pr_id').references(() => pullRequests.id, { onDelete: 'set null' }),
  ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
  provider: text('provider'),
  model: text('model'),
  durationMs: integer('duration_ms'),
  tokensIn: integer('tokens_in'),
  tokensOut: integer('tokens_out'),
  /** Estimated run cost in USD; null when unknown or the run didn't complete. */
  costUsd: doublePrecision('cost_usd'),
  status: text('status'),
  /** Failure reason when status='failed' (LLM/API error, timeout, quota, …). */
  error: text('error'),
  source: text('source', { enum: ['local', 'ci'] }).notNull().default('local'),
  findingsCount: integer('findings_count'),
  grounding: text('grounding'),
  /** Review score (0-100) for this run; null on failed/cancelled runs. */
  score: integer('score'),
  /** Findings that tripped the agent's gate (severity ≥ ciFailOn). */
  blockers: integer('blockers'),
  /** Set when the run belongs to a multi-agent run; null for single/all runs. */
  multiAgentRunId: uuid('multi_agent_run_id').references((): AnyPgColumn => multiAgentRuns.id, { onDelete: 'set null' }),
  // --- CI ingest (export-to-ci); all null for local runs ---
  ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
    onDelete: 'set null',
  }),
  ciRepo: text('ci_repo'),
  ciPrNumber: integer('ci_pr_number'),
  ciCommitSha: text('ci_commit_sha'),
  ciRunId: bigint('ci_run_id', { mode: 'number' }),
  ciRunAttempt: integer('ci_run_attempt'),
  ciRunUrl: text('ci_run_url'),
  ciVerdict: text('ci_verdict', { enum: ['passed', 'blocked', 'failed'] }),
  ciCritical: integer('ci_critical'),
  ciWarning: integer('ci_warning'),
  ciSuggestion: integer('ci_suggestion'),
  },
  (t) => [
    index('agent_runs_multi_agent_run_idx').on(t.multiAgentRunId),
    uniqueIndex('agent_runs_ci_run_uq').on(t.ciInstallationId, t.ciRunId, t.ciRunAttempt),
    index('agent_runs_ci_installation_idx').on(t.ciInstallationId),
    index('agent_runs_ws_source_ran_idx').on(t.workspaceId, t.source, t.ranAt),
  ],
);

/** Whole trace of one run as a SINGLE jsonb document. */
export const runTraces = pgTable('run_traces', {
  runId: uuid('run_id')
    .primaryKey()
    .references(() => agentRuns.id, { onDelete: 'cascade' }),
  trace: jsonb('trace').notNull(),
});

export const multiAgentRuns = pgTable('multi_agent_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
});
