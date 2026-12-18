import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  timestamp,
  doublePrecision,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { agents } from './agents';

export const ciInstallations = pgTable(
  'ci_installations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    repo: text('repo').notNull(),
    targetType: text('target_type', { enum: ['gha', 'circle', 'jenkins', 'cli'] }).notNull(),
    /** First export time; upserts must not overwrite it. */
    installedAt: timestamp('installed_at', { withTimezone: true }).defaultNow().notNull(),
    status: text('status', { enum: ['pr_open', 'manual', 'active'] }).notNull().default('manual'),
    prUrl: text('pr_url'),
    repositoryId: bigint('repository_id', { mode: 'number' }),
    workflowVersion: text('workflow_version'),
    manifestHash: text('manifest_hash'),
    manifestName: text('manifest_name'),
    triggers: jsonb('triggers').$type<string[]>().notNull().default([]),
    postAs: text('post_as', { enum: ['github_review', 'pr_comment', 'none'] })
      .notNull()
      .default('github_review'),
    ciFailOn: text('ci_fail_on', { enum: ['never', 'critical', 'warning', 'any'] })
      .notNull()
      .default('critical'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('ci_installations_agent_repo_uq').on(t.agentId, t.repo)],
);

export const ciRuns = pgTable('ci_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  ciInstallationId: uuid('ci_installation_id').references(() => ciInstallations.id, {
    onDelete: 'set null',
  }),
  prNumber: integer('pr_number'),
  ranAt: timestamp('ran_at', { withTimezone: true }),
  status: text('status'),
  findingsCount: integer('findings_count'),
  costUsd: doublePrecision('cost_usd'),
  githubUrl: text('github_url'),
  source: text('source'),
});
