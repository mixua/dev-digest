/** EvalRunService — start (pre-checks + snapshot + background run) and read API for suite runs. */
import type { EvalAgentSummary, EvalSuiteRun, EvalSuiteRunDetail } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError } from '../../platform/errors.js';
import { formatSkillForPrompt } from '../_shared/review-prompt.js';
import { toAgentSummary, toCaseResult, toSuiteRun, STALE_RUN_MS } from './mappers.js';
import { EvalRepository, type EvalStore } from './repository.js';
import { buildConfigSnapshot, datasetVersion } from './snapshot.js';
import { CASE_CAP, DEFAULT_LIMITS, RunExecutor, type ExecutorDeps } from './run-executor.js';

type Logger = { info(obj: object, msg: string): void };
type Provider = 'openai' | 'anthropic' | 'openrouter';

const errInfo = (e: unknown) => ({
  error: e instanceof Error ? e.name : 'Error',
  message: (e instanceof Error ? e.message : String(e)).slice(0, 200),
});

export interface StartedRun {
  run_id: string;
  status: 'running';
  /** Internal: resolves when the background run settles (tests). */
  done: Promise<void>;
}

export class EvalRunService {
  constructor(
    private container: Container,
    private store: EvalStore = new EvalRepository(container.db),
    private overrides: Partial<Pick<ExecutorDeps, 'now' | 'limits'>> = {},
    private executor = new RunExecutor(),
  ) {}

  private async agent(ws: string, agentId: string) {
    const a = await this.container.agentsRepo.getById(ws, agentId);
    if (!a) throw new AppError('agent_not_found', `Agent not found: ${agentId}`, 404);
    return a;
  }

  /** Pre-check order is fixed; no model call and no run row on any refusal. */
  async start(ws: string, agentId: string, logger?: Logger): Promise<StartedRun> {
    const agent = await this.agent(ws, agentId);
    const inProgress = () =>
      new AppError('eval_run_in_progress', 'An eval run is already in progress for this agent', 409);
    if (await this.store.activeRun(ws, agentId, STALE_RUN_MS)) throw inProgress();
    if ((await this.store.countConfirmed(ws, agentId)) === 0) {
      throw new AppError('no_confirmed_cases', 'No confirmed eval cases to run', 422);
    }
    let llm;
    try {
      llm = await this.container.llm(agent.provider as Provider);
    } catch (e) {
      if (e instanceof ConfigError) {
        throw new AppError('provider_not_configured', `Provider not configured: ${agent.provider}`, 422);
      }
      throw e;
    }

    // frozen snapshot: later edits to cases/agent/skills don't affect this run
    const confirmed = structuredClone(await this.store.confirmedCasesForRun(ws, agentId));
    const linked = (await this.container.agentsRepo.linkedSkills(agent.id)).filter((l) => l.skill.enabled);
    const config = buildConfigSnapshot(
      agent,
      linked.map((l) => ({ name: l.skill.name, body: l.skill.body })),
    );
    // atomic re-check: concurrent starts can both pass the early guard above
    const run = await this.store.insertRunIfIdle(ws, agentId, STALE_RUN_MS, {
      workspaceId: ws,
      agentId,
      status: 'running',
      datasetVersion: datasetVersion(confirmed),
      agentConfig: config,
      model: agent.model,
    });
    if (!run) throw inProgress();
    const deps: ExecutorDeps = {
      now: this.overrides.now ?? Date.now,
      limits: this.overrides.limits ?? DEFAULT_LIMITS,
      logger,
      store: this.store,
    };
    const done = this.executor
      .execute(
        {
          runId: run.id,
          config,
          skillPrompts: linked.map((l) => formatSkillForPrompt(l.skill)),
          toRun: confirmed.slice(0, CASE_CAP),
          overCap: confirmed.slice(CASE_CAP),
        },
        llm,
        deps,
      )
      .catch(async (err: unknown) => {
        logger?.info({ run_id: run.id, ...errInfo(err) }, 'eval run crashed');
        // written rows stay; only the run row flips to failed/interrupted
        await this.store.failRun(run.id, 'interrupted').catch((e: unknown) => {
          logger?.info({ run_id: run.id, ...errInfo(e) }, 'eval run failRun failed');
        });
      });
    return { run_id: run.id, status: 'running', done };
  }

  async listRuns(ws: string, agentId: string): Promise<EvalSuiteRun[]> {
    await this.agent(ws, agentId);
    return (await this.store.listRuns(ws, agentId)).map((r) => toSuiteRun(r.run, r.agentName));
  }

  async getRun(ws: string, runId: string): Promise<EvalSuiteRunDetail> {
    const r = await this.store.getRun(ws, runId);
    if (!r) throw new AppError('run_not_found', `Eval run not found: ${runId}`, 404);
    return { ...toSuiteRun(r.run, r.agentName), results: r.results.map(toCaseResult) };
  }

  async recentRuns(ws: string, limit = 20): Promise<EvalSuiteRun[]> {
    const n = Math.min(Math.max(Math.trunc(limit) || 20, 1), 50);
    return (await this.store.recentRuns(ws, n)).map((r) => toSuiteRun(r.run, r.agentName));
  }

  async agentSummaries(ws: string): Promise<EvalAgentSummary[]> {
    return (await this.store.agentSummaries(ws)).map((r) => toAgentSummary(r));
  }
}
