/** EvalRunService — start (pre-checks + snapshot + background run) and read API for suite runs. */
import type { EvalAgentSummary, EvalSkillSummary, EvalSuiteRun, EvalSuiteRunDetail, LLMProvider } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError } from '../../platform/errors.js';
import { formatSkillForPrompt } from '../_shared/review-prompt.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { toAgentSummary, toCaseResult, toSkillSummary, toSuiteRun, STALE_RUN_MS } from './mappers.js';
import { EvalRepository, type EvalCaseRow, type EvalStore, type InsertEvalRun, type Owner } from './repository.js';
import { BASELINE_SYSTEM_PROMPT, buildConfigSnapshot, buildSkillConfigSnapshot, datasetVersion } from './snapshot.js';
import { CASE_CAP, DEFAULT_LIMITS, RunExecutor, type ArmSpec, type ExecutorDeps } from './run-executor.js';

type Logger = { info(obj: object, msg: string): void };
type Provider = 'openai' | 'anthropic' | 'openrouter';

const errInfo = (e: unknown) => ({
  error: e instanceof Error ? e.name : 'Error',
  message: (e instanceof Error ? e.message : String(e)).slice(0, 200),
});

const inProgress = (kind: 'agent' | 'skill') =>
  new AppError('eval_run_in_progress', `An eval run is already in progress for this ${kind}`, 409);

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
  async start(
    ws: string,
    agentId: string,
    logger?: Logger,
    opts: { case_id?: string | undefined } = {},
  ): Promise<StartedRun> {
    const agent = await this.agent(ws, agentId);
    const owner = { kind: 'agent', id: agentId } as const;
    let single: EvalCaseRow | undefined;
    if (opts.case_id) {
      const c = await this.store.getCase(ws, opts.case_id);
      if (!c || c.ownerKind !== 'agent' || c.ownerId !== agentId) {
        throw new AppError('case_not_found', `Eval case not found: ${opts.case_id}`, 404);
      }
      if (c.status !== 'confirmed') {
        throw new AppError('case_not_confirmed', 'Only confirmed eval cases can be run', 422);
      }
      single = c;
    }
    if (await this.store.activeRun(ws, owner, STALE_RUN_MS)) throw inProgress('agent');
    if ((await this.store.countConfirmed(ws, owner)) === 0) {
      throw new AppError('no_confirmed_cases', 'No confirmed eval cases to run', 422);
    }
    const llm = await this.llmFor(agent.provider as Provider);

    // frozen snapshot: later edits to cases/agent/skills don't affect this run
    const confirmed = structuredClone(single ? [single] : await this.store.confirmedCasesForRun(ws, owner));
    const linked = (await this.container.agentsRepo.linkedSkills(agent.id)).filter((l) => l.skill.enabled);
    const config = buildConfigSnapshot(
      agent,
      linked.map((l) => ({ name: l.skill.name, body: l.skill.body })),
    );
    return this.launch(
      ws,
      owner,
      logger,
      llm,
      confirmed,
      {
        workspaceId: ws,
        agentId,
        status: 'running',
        scope: single ? 'single_case' : 'all',
        datasetVersion: datasetVersion(confirmed),
        agentConfig: config,
        model: agent.model,
      },
      [
        {
          arm: 'agent',
          systemPrompt: config.systemPrompt,
          model: config.model,
          strategy: config.strategy as ArmSpec['strategy'],
          skillPrompts: linked.map((l) => formatSkillForPrompt(l.skill)),
        },
      ],
    );
  }

  /** Skill run: every confirmed case runs twice, control (baseline) and treatment (baseline + this skill). */
  async startSkill(ws: string, skillId: string, logger?: Logger): Promise<StartedRun> {
    const skill = await this.container.skillsRepo.getById(ws, skillId);
    if (!skill) throw new AppError('skill_not_found', `Skill not found: ${skillId}`, 404);
    const owner = { kind: 'skill', id: skillId } as const;
    if (await this.store.activeRun(ws, owner, STALE_RUN_MS)) throw inProgress('skill');
    if ((await this.store.countConfirmed(ws, owner)) === 0) {
      throw new AppError('no_confirmed_cases', 'No confirmed eval cases to run', 422);
    }
    // resolved once per run (D-10)
    const fm = await resolveFeatureModel(this.container, ws, 'skill_eval');
    const llm = await this.llmFor(fm.provider);

    const confirmed = structuredClone(await this.store.confirmedCasesForRun(ws, owner));
    const config = buildSkillConfigSnapshot(skill, fm);
    const base = { systemPrompt: BASELINE_SYSTEM_PROMPT, model: fm.model, strategy: 'single-pass' } as const;
    return this.launch(
      ws,
      owner,
      logger,
      llm,
      confirmed,
      {
        workspaceId: ws,
        ownerKind: 'skill',
        skillId,
        status: 'running',
        scope: 'all',
        datasetVersion: datasetVersion(confirmed),
        skillConfig: config,
        model: fm.model,
      },
      [
        { arm: 'control', ...base, skillPrompts: [] },
        { arm: 'treatment', ...base, skillPrompts: [formatSkillForPrompt(skill)] },
      ],
    );
  }

  private async llmFor(provider: Provider): Promise<LLMProvider> {
    try {
      return await this.container.llm(provider);
    } catch (e) {
      if (e instanceof ConfigError) {
        throw new AppError('provider_not_configured', `Provider not configured: ${provider}`, 422);
      }
      throw e;
    }
  }

  private async launch(
    ws: string,
    owner: Owner,
    logger: Logger | undefined,
    llm: LLMProvider,
    confirmed: EvalCaseRow[],
    values: InsertEvalRun,
    arms: ArmSpec[],
  ): Promise<StartedRun> {
    // atomic re-check: concurrent starts can both pass the early guard
    const run = await this.store.insertRunIfIdle(ws, owner, STALE_RUN_MS, values);
    if (!run) throw inProgress(owner.kind);
    const deps: ExecutorDeps = {
      now: this.overrides.now ?? Date.now,
      limits: this.overrides.limits ?? DEFAULT_LIMITS,
      logger,
      store: this.store,
    };
    const done = this.executor
      .execute(
        { runId: run.id, arms, toRun: confirmed.slice(0, CASE_CAP), overCap: confirmed.slice(CASE_CAP) },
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
    return (await this.store.listRuns(ws, agentId)).map((r) => toSuiteRun(r.run, r.agentName, new Date(), r.skillName));
  }

  async listSkillRuns(ws: string, skillId: string): Promise<EvalSuiteRun[]> {
    if (!(await this.container.skillsRepo.getById(ws, skillId))) {
      throw new AppError('skill_not_found', `Skill not found: ${skillId}`, 404);
    }
    const rows = await this.store.listRuns(ws, { kind: 'skill', id: skillId });
    return rows.map((r) => toSuiteRun(r.run, r.agentName, new Date(), r.skillName));
  }

  async getRun(ws: string, runId: string): Promise<EvalSuiteRunDetail> {
    const r = await this.store.getRun(ws, runId);
    if (!r) throw new AppError('run_not_found', `Eval run not found: ${runId}`, 404);
    return { ...toSuiteRun(r.run, r.agentName, new Date(), r.skillName), results: r.results.map(toCaseResult) };
  }

  async skillSummaries(ws: string): Promise<EvalSkillSummary[]> {
    return (await this.store.skillSummaries(ws)).map((r) => toSkillSummary(r));
  }

  async recentRuns(ws: string, limit = 20): Promise<EvalSuiteRun[]> {
    const n = Math.min(Math.max(Math.trunc(limit) || 20, 1), 50);
    return (await this.store.recentRuns(ws, n)).map((r) => toSuiteRun(r.run, r.agentName));
  }

  async agentSummaries(ws: string): Promise<EvalAgentSummary[]> {
    return (await this.store.agentSummaries(ws)).map((r) => toAgentSummary(r));
  }
}
