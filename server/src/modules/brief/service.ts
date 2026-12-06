/**
 * BriefService — cached PR Why + Risk Brief. Reads stored facts, makes exactly one
 * structured LLM call on generate, grounds the output, stores {brief, meta}.
 * Never computes intent (storage read only) and never calls IntentService.
 */
import type { BlastRadius, BriefResponse, Intent } from '@devdigest/shared';
import { PrBrief } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError } from '../../platform/errors.js';
import { classifyFile } from '../_shared/smart-diff-classify.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { BlastService } from '../blast/service.js';
import { resolveSpecPaths } from '../project-context/injection.js';
import { readDocument } from '../project-context/documents.js';
import { buildBriefInput, changedRanges, parseLinkedIssue } from './input.js';
import { BriefModelOutput, groundBrief, normalizePath } from './validate.js';
import { BriefRepository, type BriefStore } from './repository.js';

type Logger = { info(obj: object, msg: string): void };

export const LLM_TIMEOUT_MS = 60_000;

export class BriefService {
  constructor(
    private container: Container,
    private logger?: Logger,
    private store: BriefStore = new BriefRepository(container.db),
  ) {}

  private async guard(workspaceId: string, prId: string) {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new AppError('pr_not_found', `Pull request not found: ${prId}`, 404);
    return pull;
  }

  async get(workspaceId: string, prId: string): Promise<BriefResponse> {
    const pull = await this.guard(workspaceId, prId);
    const stored = await this.store.get(prId);
    if (!stored) return { status: 'none' };
    return {
      status: 'ready',
      brief: stored.brief,
      meta: { ...stored.meta, stale: stored.meta.head_sha !== pull.headSha },
    };
  }

  async generate(workspaceId: string, prId: string): Promise<BriefResponse> {
    const pull = await this.guard(workspaceId, prId);
    const repo = this.container.reviewRepo;

    const intent: Intent | null = (await repo.getIntent(prId)) ?? null;
    let blast: BlastRadius | null = null;
    try {
      blast = await new BlastService(this.container).getPrBlastRadius(workspaceId, prId);
    } catch {
      blast = null; // best-effort
    }
    const fileRows = await repo.getPrFiles(prId);
    const files = fileRows.map((f) => ({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      role: classifyFile(f.path),
      ranges: changedRanges(f.patch),
    }));

    let issue: { title: string; body: string | null } | null = null;
    const n = parseLinkedIssue(pull.body);
    if (n != null) {
      try {
        const repoRow = await repo.getRepo(pull.repoId);
        const github = await this.container.github();
        if (repoRow) {
          const fetched = await github.getIssue({ owner: repoRow.owner, name: repoRow.name }, n);
          issue = { title: fetched.title, body: fetched.body ?? null };
        }
      } catch {
        issue = null; // best-effort
      }
    }

    // Project-context specs: enabled agents + enabled linked skills, guarded read, fail-soft.
    const agents = await this.container.agentsRepo.listEnabled(workspaceId);
    const enabledSkills = (
      await Promise.all(agents.map((a) => this.container.agentsRepo.linkedSkills(a.id)))
    ).flat().filter((l) => l.skill.enabled);
    const specPaths = resolveSpecPaths({
      agentPaths: agents.flatMap((a) => a.contextDocPaths ?? []),
      loadedSkills: enabledSkills.map((l) => ({ paths: l.skill.contextDocPaths ?? [] })),
    });
    const specs: { path: string; text: string }[] = [];
    const specsMissing: string[] = [];
    const repoRow = await repo.getRepo(pull.repoId);
    for (const p of specPaths) {
      try {
        if (!repoRow) throw new Error('repo not found');
        specs.push({ path: p, text: await readDocument(this.container.git, { owner: repoRow.owner, name: repoRow.name }, p) });
      } catch {
        specsMissing.push(p);
      }
    }

    const input = buildBriefInput({
      title: pull.title,
      intent,
      blast,
      files,
      prBody: pull.body,
      issue,
      specs,
    });

    const { provider, model } = await resolveFeatureModel(this.container, workspaceId, 'risk_brief');
    let llm;
    try {
      llm = await this.container.llm(provider);
    } catch (err) {
      if (err instanceof ConfigError) {
        throw new AppError('model_not_configured', `No API key configured for provider ${provider}`, 422);
      }
      throw new AppError('llm_failed', 'Brief generation failed', 502);
    }

    let result;
    try {
      result = await llm.completeStructured({
        model,
        schema: BriefModelOutput,
        schemaName: 'PrBrief',
        messages: input.messages,
        temperature: 0.1,
        maxRetries: 0, // exactly one LLM call
        timeoutMs: LLM_TIMEOUT_MS,
      });
    } catch {
      // Safe message only: never echo provider payloads.
      throw new AppError('llm_failed', 'Brief generation failed', 502);
    }

    const callerFiles = (blast?.downstream ?? []).flatMap((d) => d.callers.map((c) => c.file));
    const allowed = new Set([...files.map((f) => f.path), ...callerFiles].map(normalizePath));
    const ranges = new Map(files.map((f) => [normalizePath(f.path), f.ranges ?? []]));
    const grounded = groundBrief(result.data, allowed, ranges);

    const brief = PrBrief.parse({
      summary: result.data.summary,
      intent,
      blast,
      risks: { risks: grounded.risks },
      review_focus: grounded.review_focus,
      history: { history: [] },
      missing: input.missing,
    });
    const meta = {
      head_sha: pull.headSha,
      model: result.model,
      tokens_in: result.tokensIn,
      tokens_out: result.tokensOut,
      cost_usd: result.costUsd ?? null,
      generated_at: new Date().toISOString(),
    };
    await this.store.upsert(prId, { brief, meta });

    this.logger?.info(
      {
        prId,
        llmCalls: 1,
        model: meta.model,
        estTokens: input.estTokens,
        tokensIn: meta.tokens_in,
        tokensOut: meta.tokens_out,
        truncated: input.truncated,
        omittedFiles: input.omittedFiles,
        specs_read: specs.map((s) => s.path),
        specs_missing: specsMissing,
        dropped: grounded.dropped.map((d) => ({ kind: d.kind, reason: d.reason })),
        clamped: grounded.clamped.map((d) => ({ kind: d.kind, reason: d.reason })),
      },
      'brief: generated (1 LLM call)',
    );

    return { status: 'ready', brief, meta: { ...meta, stale: false } };
  }
}
