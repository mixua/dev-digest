import type { Container } from '../../platform/container.js';
import type {
  AgentRunEstimate,
  MultiAgentColumn,
  MultiAgentLatest,
  MultiAgentRunDetail,
  MultiAgentRunStatus,
  MultiAgentStartResponse,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import { ReviewRepository } from './repository.js';
import * as repo from './repository/multi-agent.repo.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { findingRowToDto } from './helpers.js';
import { groupFindings } from './multi-agent-grouping.js';

const UNKNOWN_AGENT = 'Unknown agent';
const ESTIMATE_SAMPLE = 10;

function normaliseStatus(s: string | null): MultiAgentRunStatus {
  return s === 'done' || s === 'failed' || s === 'cancelled' ? s : 'running';
}

const avg = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Multi-agent review: one parent run, N concurrent child agent runs, grouped read model. */
export class MultiAgentService {
  private reviews: ReviewRepository;

  constructor(private container: Container) {
    this.reviews = new ReviewRepository(container.db);
  }

  async start(
    workspaceId: string,
    prId: string,
    agentIds: string[],
    logger?: Logger,
  ): Promise<MultiAgentStartResponse> {
    const pull = await this.reviews.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    // Resolve every agent before inserting anything.
    const agents: AgentRow[] = [];
    for (const id of agentIds) {
      const agent = await this.container.agentsRepo.getById(workspaceId, id);
      if (!agent) throw new AppError('agent_not_found', `Agent not found: ${id}`, 404);
      agents.push(agent);
    }
    const prRepo = await this.reviews.getRepo(pull.repoId);
    if (!prRepo) throw new NotFoundError('Repo not found');

    const { id, runs } = await repo.createMultiRun(this.container.db, {
      workspaceId,
      prId,
      agents: agents.map((a) => ({ id: a.id, name: a.name, provider: a.provider, model: a.model })),
    });
    const jobs = runs.map((r, i) => ({ agent: agents[i]!, runId: r.run_id }));

    // Fire-and-forget: the response returns the runIds now.
    void new ReviewRunExecutor(this.container, this.reviews, this.container.agentsRepo)
      .executeRuns(workspaceId, pull, prRepo, jobs, logger)
      .catch((err) => {
        logger?.error({ prId, multiRunId: id, err: (err as Error).message }, 'multi-agent: background execution crashed');
      });

    return { id, pr_id: prId, runs };
  }

  async read(workspaceId: string, id: string): Promise<MultiAgentRunDetail> {
    const multi = await repo.getMultiRun(this.container.db, workspaceId, id);
    if (!multi) throw new NotFoundError('Multi-agent run not found');

    const children = await repo.childRuns(this.container.db, id);
    const reviews = await repo.reviewsForRuns(
      this.container.db,
      children.map((c) => c.run.id),
    );
    // reviews are newest-first: keep the first per run
    const byRun = new Map<string | null, (typeof reviews)[number]>();
    for (const r of reviews) if (!byRun.has(r.review.runId)) byRun.set(r.review.runId, r);

    const columns: MultiAgentColumn[] = children
      .map(({ run, agentName }): MultiAgentColumn => {
        const r = byRun.get(run.id);
        return {
          run_id: run.id,
          agent_id: run.agentId,
          agent_name: agentName ?? UNKNOWN_AGENT,
          status: normaliseStatus(run.status),
          error: run.error,
          verdict: (r?.review.verdict as MultiAgentColumn['verdict']) ?? null,
          score: r?.review.score ?? run.score ?? null,
          summary: r?.review.summary ?? null,
          duration_ms: run.durationMs,
          cost_usd: run.costUsd,
          tokens_in: run.tokensIn,
          tokens_out: run.tokensOut,
          findings: (r?.findings ?? []).map((f) => findingRowToDto(f, f.evalCaseId)),
        };
      })
      .sort((a, b) => a.agent_name.localeCompare(b.agent_name) || a.run_id.localeCompare(b.run_id));

    const durations = columns.map((c) => c.duration_ms).filter((d): d is number => d !== null);
    const costs = columns.map((c) => c.cost_usd).filter((c): c is number => c !== null);

    return {
      id: multi.id,
      pr_id: multi.prId,
      pr_number: multi.prNumber,
      pr_title: multi.prTitle,
      repo_id: multi.repoId,
      repo_full_name: multi.repoFullName,
      head_sha: multi.headSha ?? null,
      ran_at: multi.ranAt.toISOString(),
      agent_count: columns.length,
      total_duration_ms: durations.length ? Math.max(...durations) : null,
      total_cost_usd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
      columns,
      groups: groupFindings(columns),
    };
  }

  latest(workspaceId: string): Promise<MultiAgentLatest> {
    return repo.latestMultiRun(this.container.db, workspaceId);
  }

  async latestForPr(workspaceId: string, prId: string): Promise<MultiAgentLatest> {
    const pull = await this.reviews.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return repo.latestMultiRun(this.container.db, workspaceId, prId);
  }

  async estimates(workspaceId: string): Promise<AgentRunEstimate[]> {
    const agents = await this.container.agentsRepo.list(workspaceId);
    return Promise.all(
      agents.map(async (a) => {
        const runs = await repo.recentDoneRuns(this.container.db, workspaceId, a.id, ESTIMATE_SAMPLE);
        return {
          agent_id: a.id,
          avg_duration_ms: avg(runs.map((r) => r.durationMs).filter((d): d is number => d !== null)),
          avg_cost_usd: avg(runs.map((r) => r.costUsd).filter((c): c is number => c !== null)),
          sample_size: runs.length,
        };
      }),
    );
  }
}
