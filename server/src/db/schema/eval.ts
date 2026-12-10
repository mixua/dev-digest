import { pgTable, uuid, text, integer, boolean, jsonb, timestamp, doublePrecision, index } from 'drizzle-orm/pg-core';
import { workspaces } from './core';
import { pullRequests } from './pulls';
import { agents } from './agents';
import { skills } from './skills';
import { findings } from './reviews';

// ============================================================ Eval / Conformance / Compose

export const evalCases = pgTable(
  'eval_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['skill', 'agent'] }).notNull(),
    ownerId: uuid('owner_id').notNull(),
    name: text('name').notNull(),
    inputDiff: text('input_diff'),
    inputFiles: jsonb('input_files'),
    inputMeta: jsonb('input_meta'),
    expectedOutput: jsonb('expected_output'),
    notes: text('notes'),
    expectation: text('expectation', { enum: ['must_find', 'must_not_flag'] }).notNull().default('must_find'),
    status: text('status', { enum: ['draft', 'confirmed'] }).notNull().default('draft'),
    origin: text('origin', { enum: ['finding', 'manual'] }).notNull().default('finding'),
    file: text('file'),
    startLine: integer('start_line'),
    endLine: integer('end_line'),
    severity: text('severity'),
    category: text('category'),
    sourceFindingId: uuid('source_finding_id')
      .references(() => findings.id, { onDelete: 'set null' })
      .unique(),
    sourcePrId: uuid('source_pr_id').references(() => pullRequests.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('eval_cases_owner_idx').on(t.workspaceId, t.ownerKind, t.ownerId)],
);

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id').references(() => evalCases.id, { onDelete: 'cascade' }),
    ranAt: timestamp('ran_at', { withTimezone: true }).defaultNow().notNull(),
    actualOutput: jsonb('actual_output'),
    pass: boolean('pass'),
    recall: doublePrecision('recall'),
    precision: doublePrecision('precision'),
    citationAccuracy: doublePrecision('citation_accuracy'),
    durationMs: integer('duration_ms'),
    costUsd: doublePrecision('cost_usd'),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'cascade' }),
    ownerKind: text('owner_kind', { enum: ['agent', 'skill'] }).notNull().default('agent'),
    skillId: uuid('skill_id').references(() => skills.id, { onDelete: 'cascade' }),
    scope: text('scope', { enum: ['all', 'single_case'] }).notNull().default('all'),
    skillConfig: jsonb('skill_config'),
    controlMetrics: jsonb('control_metrics'),
    deltaMetrics: jsonb('delta_metrics'),
    armStats: jsonb('arm_stats'),
    status: text('status', { enum: ['running', 'completed', 'partial', 'failed'] })
      .notNull()
      .default('running'),
    statusReason: text('status_reason'),
    datasetVersion: text('dataset_version'),
    agentConfig: jsonb('agent_config'),
    model: text('model'),
    invalidCitations: integer('invalid_citations'),
    unlabeled: integer('unlabeled'),
    passed: integer('passed'),
    total: integer('total'),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    index('eval_runs_agent_ran_idx').on(t.agentId, t.ranAt),
    index('eval_runs_workspace_ran_idx').on(t.workspaceId, t.ranAt),
    index('eval_runs_skill_ran_idx').on(t.skillId, t.ranAt),
  ],
);

export const evalRunResults = pgTable(
  'eval_run_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => evalRuns.id, { onDelete: 'cascade' }),
    caseId: uuid('case_id').references(() => evalCases.id, { onDelete: 'set null' }),
    position: integer('position').notNull(),
    arm: text('arm', { enum: ['agent', 'control', 'treatment'] }).notNull().default('agent'),
    caseSnapshot: jsonb('case_snapshot').notNull(),
    outcome: text('outcome', { enum: ['pass', 'fail', 'error', 'skipped'] }).notNull(),
    passed: boolean('passed').notNull(),
    errorReason: text('error_reason'),
    findings: jsonb('findings').notNull().default([]),
    missed: boolean('missed').notNull().default(false),
    dropped: jsonb('dropped').notNull().default([]),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    costUsd: doublePrecision('cost_usd'),
    durationMs: integer('duration_ms'),
  },
  (t) => [index('eval_run_results_run_idx').on(t.runId), index('eval_run_results_case_idx').on(t.caseId)],
);

export const conformanceChecks = pgTable('conformance_checks', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  specId: text('spec_id').notNull(),
  completenessPct: doublePrecision('completeness_pct'),
  items: jsonb('items'),
});

export const composedReviews = pgTable('composed_reviews', {
  id: uuid('id').primaryKey().defaultRandom(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => pullRequests.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  verdict: text('verdict'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  githubReviewId: text('github_review_id'),
});
