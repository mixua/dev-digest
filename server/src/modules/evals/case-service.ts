import type {
  CreateEvalCaseBody,
  EvalCasePreview,
  EvalCaseRecord,
  ManualEvalCaseBody,
  UpdateEvalCaseBody,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ValidationError } from '../../platform/errors.js';
import { loadDiff, parseUnifiedDiff } from '../_shared/diff-loader.js';
import { EvalRepository, type EvalStore, type OwnerArg } from './repository.js';
import { toCaseRecord } from './mappers.js';
import { defaultCaseName, extractFragment, parseManualDiff, rangeInFragment } from './snapshot.js';

const notFound = (code: string, message: string) => new AppError(code, message, 404);
const unprocessable = (code: string, message: string) => new AppError(code, message, 422);

export class EvalCaseService {
  constructor(
    private container: Container,
    private store: EvalStore = new EvalRepository(container.db),
  ) {}

  private async requireAgent(ws: string, agentId: string) {
    const agent = await this.container.agentsRepo.getById(ws, agentId);
    if (!agent) throw notFound('agent_not_found', 'Agent not found');
    return agent;
  }

  /** Owner must exist in the workspace: agent_not_found / skill_not_found (404). */
  private async requireOwner(ws: string, owner: OwnerArg) {
    if (typeof owner === 'string' || owner.kind === 'agent') {
      await this.requireAgent(ws, typeof owner === 'string' ? owner : owner.id);
    } else if (!(await this.container.skillsRepo.getById(ws, owner.id))) {
      throw notFound('skill_not_found', 'Skill not found');
    }
  }

  /** Manual diff → single-file diff + file; maps domain errors to 422. */
  private parseManual(text: string) {
    try {
      return parseManualDiff(text, parseUnifiedDiff);
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      if (m === 'fragment_too_large') throw unprocessable('fragment_too_large', 'Diff fragment too large');
      throw unprocessable('invalid_diff', 'Diff must contain exactly one file with added or changed lines');
    }
  }

  /** Validates a manual body (diff then range) and returns the derived file. */
  validateManual(body: Pick<ManualEvalCaseBody, 'input_diff' | 'start_line' | 'end_line'>) {
    const { diff, file } = this.parseManual(body.input_diff);
    if (rangeInFragment(diff, file, body.start_line, body.end_line) !== 'ok') {
      throw unprocessable('invalid_range', 'Line range is outside the diff');
    }
    return { diff, file };
  }

  async createManual(ws: string, owner: OwnerArg, body: ManualEvalCaseBody): Promise<EvalCaseRecord> {
    await this.requireOwner(ws, owner);
    const o = typeof owner === 'string' ? { kind: 'agent' as const, id: owner } : owner;
    const { file } = this.validateManual(body);
    const meta =
      body.pr_title || body.pr_description
        ? { title: body.pr_title || null, description: body.pr_description || null }
        : null;
    const mustFind = body.expectation === 'must_find';
    // owner/origin/status/source_* are server-decided, never from the body
    const row = await this.store.insertManualCase({
      workspaceId: ws,
      ownerKind: o.kind,
      ownerId: o.id,
      origin: 'manual',
      name: body.name,
      inputDiff: body.input_diff,
      inputMeta: meta,
      expectedOutput: mustFind
        ? {
            ...(body.severity && { severity: body.severity }),
            ...(body.category && { category: body.category }),
            file,
            start_line: body.start_line,
            end_line: body.end_line,
          }
        : [],
      notes: body.notes ?? null,
      expectation: body.expectation,
      status: 'confirmed',
      file,
      startLine: body.start_line,
      endLine: body.end_line,
      severity: body.severity ?? null,
      category: body.category ?? null,
      sourceFindingId: null,
      sourcePrId: null,
    });
    return toCaseRecord(row, null);
  }

  /** Read-only: builds the proposed case; persists nothing and never calls an LLM. */
  async preview(ws: string, findingId: string): Promise<EvalCasePreview> {
    const repo = this.container.reviewRepo;
    const ctx = await repo.findingContext(findingId);
    if (!ctx || ctx.pull.workspaceId !== ws) throw notFound('finding_not_found', 'Finding not found');
    const { finding, review, pull } = ctx;

    const accepted = finding.acceptedAt != null;
    const dismissed = finding.dismissedAt != null;
    if (!accepted && !dismissed) throw unprocessable('finding_undecided', 'Accept or dismiss the finding first');
    if (!review.agentId) throw unprocessable('finding_has_no_agent', 'Finding has no agent');
    const agent = await this.container.agentsRepo.getById(ws, review.agentId);
    if (!agent) throw unprocessable('finding_has_no_agent', 'Finding has no agent');

    const repoRow = await repo.getRepo(pull.repoId);
    if (!repoRow) throw unprocessable('diff_unavailable', 'Diff unavailable');
    const diff = await loadDiff(this.container, repo, ws, pull, repoRow);
    let fragment: { text: string };
    try {
      fragment = extractFragment(diff, finding.file);
    } catch (e) {
      const tooLarge = e instanceof Error && e.message === 'fragment_too_large';
      throw unprocessable(
        tooLarge ? 'fragment_too_large' : 'diff_unavailable',
        tooLarge ? 'Diff fragment too large' : 'Diff unavailable',
      );
    }

    return {
      name: defaultCaseName(finding.category, finding.file, finding.startLine),
      expectation: accepted ? 'must_find' : 'must_not_flag',
      file: finding.file,
      start_line: finding.startLine,
      end_line: finding.endLine,
      severity: finding.severity as EvalCasePreview['severity'],
      category: finding.category as EvalCasePreview['category'],
      title: finding.title,
      notes: null,
      input_diff: fragment.text,
      input_meta: {
        repo_full_name: repoRow.fullName,
        pr_number: pull.number,
        title: pull.title,
        author: pull.author,
        description: pull.body ?? null,
      },
      agent_id: agent.id,
      agent_name: agent.name,
      source_finding_id: finding.id,
    };
  }

  async create(
    ws: string,
    findingId: string,
    body: CreateEvalCaseBody,
  ): Promise<{ case: EvalCaseRecord; created: boolean }> {
    const existing = await this.store.getCaseBySourceFinding(ws, findingId);
    if (existing) return { case: toCaseRecord(existing, null), created: false };

    const p = await this.preview(ws, findingId);
    const start = body.start_line ?? p.start_line;
    const end = body.end_line ?? p.end_line;
    if (rangeInFragment(parseUnifiedDiff(p.input_diff), p.file, start, end) !== 'ok') {
      throw unprocessable('invalid_range', 'Line range is outside the diff');
    }
    const ctx = await this.container.reviewRepo.findingContext(findingId);
    const mustFind = p.expectation === 'must_find';
    const { row, created } = await this.store.insertCase({
      workspaceId: ws,
      ownerKind: 'agent',
      ownerId: p.agent_id,
      name: body.name ?? p.name,
      inputDiff: p.input_diff,
      inputMeta: p.input_meta,
      expectedOutput: mustFind
        ? { severity: p.severity, category: p.category, title: p.title, file: p.file, start_line: start, end_line: end }
        : [],
      notes: body.notes ?? p.notes,
      expectation: p.expectation,
      status: mustFind ? 'confirmed' : 'draft',
      file: p.file,
      startLine: start,
      endLine: end,
      severity: p.severity,
      category: p.category,
      sourceFindingId: p.source_finding_id,
      sourcePrId: ctx?.pull.id ?? null,
    });
    return { case: toCaseRecord(row, null), created };
  }

  async get(ws: string, caseId: string): Promise<EvalCaseRecord> {
    const row = await this.store.getCase(ws, caseId);
    if (!row) throw notFound('case_not_found', 'Case not found');
    return toCaseRecord(row, null);
  }

  async list(ws: string, owner: OwnerArg): Promise<EvalCaseRecord[]> {
    await this.requireOwner(ws, owner);
    const rows = await this.store.listCases(ws, owner);
    return rows.map((r) => toCaseRecord(r.row, r.latest));
  }

  async update(ws: string, caseId: string, body: UpdateEvalCaseBody): Promise<EvalCaseRecord> {
    const row = await this.store.getCase(ws, caseId);
    if (!row) throw notFound('case_not_found', 'Case not found');

    if (body.expectation !== undefined && body.expectation !== row.expectation && row.status === 'confirmed') {
      throw new ValidationError('Expectation of a confirmed case cannot change');
    }
    if (body.status !== undefined && body.status !== 'confirmed') {
      throw new ValidationError('Status can only change to confirmed');
    }

    // input_diff is editable on manual cases only; ignored for finding-derived ones (AC-68)
    let diffPatch: { inputDiff: string; file: string } | undefined;
    let diffText = row.inputDiff ?? '';
    let file = row.file;
    if (body.input_diff !== undefined && row.origin === 'manual') {
      const parsed = this.parseManual(body.input_diff);
      diffPatch = { inputDiff: body.input_diff, file: parsed.file };
      diffText = body.input_diff;
      file = parsed.file;
    }

    if (body.start_line !== undefined || body.end_line !== undefined || diffPatch) {
      const start = body.start_line ?? row.startLine;
      const end = body.end_line ?? row.endLine;
      const ok =
        start != null &&
        end != null &&
        file != null &&
        rangeInFragment(parseUnifiedDiff(diffText), file, start, end) === 'ok';
      if (!ok) throw unprocessable('invalid_range', 'Line range is outside the diff');
    }

    // Whitelisted fields only; meta / source_* / owner / origin are never patched.
    const updated = await this.store.updateCase(ws, caseId, {
      ...(body.name !== undefined && { name: body.name }),
      ...(body.notes !== undefined && { notes: body.notes }),
      ...(body.start_line !== undefined && { startLine: body.start_line }),
      ...(body.end_line !== undefined && { endLine: body.end_line }),
      ...(body.expectation !== undefined && { expectation: body.expectation }),
      ...(body.status !== undefined && { status: body.status }),
      ...diffPatch,
    });
    if (!updated) throw notFound('case_not_found', 'Case not found');
    return toCaseRecord(updated, null);
  }

  /** Run results keep their snapshot; the FK nulls their case_id. */
  async delete(ws: string, caseId: string): Promise<void> {
    const row = await this.store.getCase(ws, caseId);
    if (!row || !(await this.store.deleteCase(ws, caseId))) throw notFound('case_not_found', 'Case not found');
  }
}
