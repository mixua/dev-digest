/** EvalDryRunService — one model call on an unsaved case; persists nothing (AC-58). */
import { randomUUID } from 'node:crypto';
import type {
  EvalCasePreview,
  EvalDryRunResult,
  FeatureModelChoice,
  FindingDryRunBody,
  LLMProvider,
  ManualEvalCaseBody,
  UnifiedDiff,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError } from '../../platform/errors.js';
import { parseUnifiedDiff } from '../_shared/diff-loader.js';
import { formatSkillForPrompt } from '../_shared/review-prompt.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { buildCaseInput } from './case-input.js';
import { EvalCaseService } from './case-service.js';
import { executeCase } from './execute-case.js';
import { scoreCase } from './scoring.js';
import { BASELINE_SYSTEM_PROMPT, rangeInFragment } from './snapshot.js';

type Provider = 'openai' | 'anthropic' | 'openrouter';

export const DRY_RUN_TIMEOUT_MS = 120_000;

interface Prepared {
  diff: UnifiedDiff;
  file: string;
  start: number;
  end: number;
  expectation: 'must_find' | 'must_not_flag';
  inputMeta: unknown;
  systemPrompt: string;
  provider: string;
  model: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  skills: string[];
}

export class EvalDryRunService {
  constructor(
    private container: Container,
    private cases: Pick<EvalCaseService, 'preview' | 'validateManual'> = new EvalCaseService(container),
    private timeoutMs = DRY_RUN_TIMEOUT_MS,
    private resolveModel: (ws: string) => Promise<FeatureModelChoice> = (ws) =>
      resolveFeatureModel(container, ws, 'skill_eval'),
  ) {}

  private async agentConfig(ws: string, agentId: string, code: string, status: number) {
    const agent = await this.container.agentsRepo.getById(ws, agentId);
    if (!agent) throw new AppError(code, 'Agent not found', status);
    const linked = (await this.container.agentsRepo.linkedSkills(agent.id)).filter((l) => l.skill.enabled);
    return {
      systemPrompt: agent.systemPrompt,
      provider: agent.provider,
      model: agent.model,
      strategy: agent.strategy as Prepared['strategy'],
      skills: linked.map((l) => formatSkillForPrompt(l.skill)),
    };
  }

  async dryRunFinding(ws: string, findingId: string, body: FindingDryRunBody = {}): Promise<EvalDryRunResult> {
    const p: EvalCasePreview = await this.cases.preview(ws, findingId);
    const diff = parseUnifiedDiff(p.input_diff);
    const start = body.start_line ?? p.start_line;
    const end = body.end_line ?? p.end_line;
    if (rangeInFragment(diff, p.file, start, end) !== 'ok') {
      throw new AppError('invalid_range', 'Line range is outside the diff', 422);
    }
    const cfg = await this.agentConfig(ws, p.agent_id, 'finding_has_no_agent', 422);
    return this.run(ws, {
      diff, file: p.file, start, end, expectation: p.expectation, inputMeta: p.input_meta, ...cfg,
    });
  }

  async dryRunAgent(ws: string, agentId: string, body: ManualEvalCaseBody): Promise<EvalDryRunResult> {
    const cfg = await this.agentConfig(ws, agentId, 'agent_not_found', 404);
    return this.run(ws, { ...this.manual(body), ...cfg });
  }

  /** Treatment arm only (D-12): baseline prompt + the skill, model from `skill_eval`. */
  async dryRunSkill(ws: string, skillId: string, body: ManualEvalCaseBody): Promise<EvalDryRunResult> {
    const skill = await this.container.skillsRepo.getById(ws, skillId);
    if (!skill) throw new AppError('skill_not_found', 'Skill not found', 404);
    const m = this.manual(body);
    const fm = await this.resolveModel(ws);
    return this.run(ws, {
      ...m,
      systemPrompt: BASELINE_SYSTEM_PROMPT,
      provider: fm.provider,
      model: fm.model,
      strategy: 'single-pass',
      skills: [formatSkillForPrompt(skill)],
    });
  }

  private manual(body: ManualEvalCaseBody) {
    const { diff, file } = this.cases.validateManual(body);
    return {
      diff,
      file,
      start: body.start_line,
      end: body.end_line,
      expectation: body.expectation,
      inputMeta:
        body.pr_title || body.pr_description
          ? { title: body.pr_title || null, description: body.pr_description || null }
          : null,
    };
  }

  /** All validation is done by now; resolve the provider, then exactly one call. */
  private async run(ws: string, p: Prepared): Promise<EvalDryRunResult> {
    let llm: LLMProvider;
    try {
      llm = await this.container.llm(p.provider as Provider);
    } catch (e) {
      if (e instanceof ConfigError) {
        throw new AppError('provider_not_configured', `Provider not configured: ${p.provider}`, 422);
      }
      throw e;
    }
    // name / notes / expectation never reach the model (AC-20)
    const input = buildCaseInput({ inputMeta: p.inputMeta });
    const out = await executeCase(
      {
        systemPrompt: p.systemPrompt,
        model: p.model,
        strategy: p.strategy,
        skills: p.skills,
        diff: p.diff,
        task: input.task,
        prDescription: input.prDescription,
        sessionId: `eval-dry:${ws}:${randomUUID()}`,
      },
      llm,
      this.timeoutMs,
    );
    if (out.status === 'error') {
      if (out.reason === 'timeout') throw new AppError('eval_timeout', 'The model call timed out', 504);
      throw new AppError('llm_failed', 'The model call failed', 502);
    }
    const score = scoreCase(
      { id: 'dry-run', expectation: p.expectation, file: p.file, start_line: p.start, end_line: p.end },
      { caseId: 'dry-run', status: 'executed', kept: out.kept, droppedCount: out.dropped.length },
    );
    return {
      outcome: score.outcome,
      passed: score.passed,
      expected: p.expectation === 'must_find' ? 1 : 0,
      got: score.got,
      findings: out.kept.map((finding, i) => ({ finding, classification: score.classifications[i]! })),
      dropped: out.dropped,
      tokens_in: out.tokensIn,
      tokens_out: out.tokensOut,
      cost_usd: out.costUsd,
      duration_ms: out.durationMs,
      model: p.model,
      calls: 1,
    };
  }
}
