/** In-memory EvalStore + scripted LLM + fake container for eval run tests (no DB, no network). */
import type { Finding, LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import type { Container } from '../../src/platform/container.js';
import { ConfigError } from '../../src/platform/errors.js';
import type {
  EvalCaseRow,
  EvalResultRow,
  EvalRunRow,
  EvalStore,
  FinishRunArg,
  InsertEvalResult,
  OwnerArg,
} from '../../src/modules/evals/repository.js';

export const WS = 'ws1';
export const AGENT = 'agent1';
export const SKILL = 'skill1';

const asOwner = (o: OwnerArg) => (typeof o === 'string' ? { kind: 'agent' as const, id: o } : o);

export const diffText = (file = 'src/a.ts', n = 5): string =>
  `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,1 +1,${n} @@\n` +
  Array.from({ length: n }, (_, i) => `+line ${i + 1}`).join('\n') +
  '\n';

export const finding = (file = 'src/a.ts', start = 1, end = 2): Finding => ({
  id: `f-${file}-${start}`,
  severity: 'WARNING',
  category: 'bug',
  title: 'something',
  file,
  start_line: start,
  end_line: end,
  rationale: 'because',
  confidence: 0.9,
});

export function makeCase(i: number, over: Partial<EvalCaseRow> = {}): EvalCaseRow {
  return {
    id: `case-${String(i).padStart(3, '0')}`,
    workspaceId: WS,
    ownerKind: 'agent',
    ownerId: AGENT,
    name: `SECRETNAME-${i}`,
    inputDiff: diffText(),
    inputFiles: null,
    inputMeta: { repo_full_name: 'o/r', pr_number: 7, title: 'Add thing', author: 'bob', description: 'desc' },
    expectedOutput: null,
    notes: `HIDDENNOTES-${i}`,
    expectation: 'must_find',
    status: 'confirmed',
    file: 'src/a.ts',
    startLine: 1,
    endLine: 2,
    severity: 'WARNING',
    category: 'bug',
    sourceFindingId: null,
    sourcePrId: null,
    createdAt: new Date(2026, 0, 1, 0, i),
    updatedAt: new Date(2026, 0, 1, 0, i),
    ...over,
  };
}

export class MemStore implements EvalStore {
  cases: EvalCaseRow[] = [];
  runs: EvalRunRow[] = [];
  results: (EvalResultRow & { runId: string })[] = [];
  failedWith: string[] = [];
  failInsertResultOn: number | null = null;
  private inserted = 0;

  private ownedBy(o: OwnerArg) {
    const { kind, id } = asOwner(o);
    return this.cases.filter((c) => c.ownerKind === kind && c.ownerId === id);
  }
  async confirmedCasesForRun(_ws?: string, owner: OwnerArg = AGENT) {
    return this.ownedBy(owner).filter((c) => c.status === 'confirmed');
  }
  async countConfirmed(_ws?: string, owner: OwnerArg = AGENT) {
    return (await this.confirmedCasesForRun(_ws, owner)).length;
  }
  async getCase(_ws: string, id: string) {
    return this.cases.find((c) => c.id === id);
  }
  async getConfirmedCaseOfOwner(_ws: string, owner: OwnerArg, caseId: string) {
    return this.ownedBy(owner).find((c) => c.id === caseId && c.status === 'confirmed');
  }
  async insertRun(values: Partial<EvalRunRow>) {
    const row = {
      id: `run-${this.runs.length + 1}`,
      caseId: null, ranAt: new Date(), actualOutput: null, pass: null, recall: null, precision: null,
      citationAccuracy: null, durationMs: null, costUsd: null, workspaceId: WS, agentId: values.ownerKind === 'skill' ? null : AGENT,
      status: 'running', statusReason: null, datasetVersion: null, agentConfig: null, model: null,
      invalidCitations: null, unlabeled: null, passed: null, total: null, tokensIn: null, tokensOut: null,
      finishedAt: null, ownerKind: 'agent', skillId: null, scope: 'all', skillConfig: null,
      controlMetrics: null, deltaMetrics: null, armStats: null,
      ...values,
    } as EvalRunRow;
    this.runs.push(row);
    return row;
  }
  async insertResult(runId: string, row: InsertEvalResult) {
    if (this.failInsertResultOn != null && ++this.inserted === this.failInsertResultOn) {
      throw new Error('simulated crash');
    }
    this.results.push({ id: `res-${this.results.length + 1}`, runId, ...row } as never);
  }
  async insertSkippedResults(runId: string, rows: InsertEvalResult[]) {
    for (const r of rows) this.results.push({ id: `res-${this.results.length + 1}`, runId, ...r } as never);
  }
  async finishRun(runId: string, f: FinishRunArg) {
    const r = this.runs.find((x) => x.id === runId)!;
    Object.assign(r, {
      status: f.status, statusReason: f.statusReason, recall: f.metrics.recall, precision: f.metrics.precision,
      citationAccuracy: f.metrics.citation_accuracy, invalidCitations: f.metrics.invalid_citations,
      unlabeled: f.metrics.unlabeled, passed: f.passed, total: f.total, tokensIn: f.tokensIn,
      tokensOut: f.tokensOut, costUsd: f.costUsd, durationMs: f.durationMs, finishedAt: f.finishedAt,
      ...(f.controlMetrics !== undefined && { controlMetrics: f.controlMetrics }),
      ...(f.deltaMetrics !== undefined && { deltaMetrics: f.deltaMetrics }),
      ...(f.armStats !== undefined && { armStats: f.armStats }),
    } as Partial<EvalRunRow>);
  }
  async failRun(runId: string, reason: string) {
    this.failedWith.push(reason);
    const r = this.runs.find((x) => x.id === runId)!;
    if (r.status === 'running') Object.assign(r, { status: 'failed', statusReason: reason, finishedAt: new Date() });
  }
  async activeRun(_ws: string, owner: OwnerArg, staleAfterMs: number) {
    const o = asOwner(owner);
    return this.runs.find(
      (r) =>
        r.ownerKind === o.kind &&
        (o.kind === 'agent' ? r.agentId : r.skillId) === o.id &&
        r.status === 'running' &&
        Date.now() - r.ranAt.getTime() < staleAfterMs,
    );
  }
  async insertRunIfIdle(ws: string, owner: OwnerArg, staleAfterMs: number, values: Partial<EvalRunRow>) {
    if (await this.activeRun(ws, owner, staleAfterMs)) return undefined;
    return this.insertRun(values);
  }
  async listRuns(_ws?: string, owner?: OwnerArg) {
    const o = owner ? asOwner(owner) : undefined;
    return this.runs
      .filter((r) => !o || (r.ownerKind === o.kind && (o.kind === 'agent' ? r.agentId : r.skillId) === o.id))
      .map((run) => ({ run, agentName: run.ownerKind === 'skill' ? null : 'Agent', skillName: run.ownerKind === 'skill' ? 'Skill' : null }));
  }
  async getRun(_ws: string, id: string) {
    const run = this.runs.find((r) => r.id === id);
    if (!run) return undefined;
    return {
      run,
      agentName: run.ownerKind === 'skill' ? null : 'Agent',
      skillName: run.ownerKind === 'skill' ? 'Skill' : null,
      results: this.results.filter((r) => r.runId === id).sort((a, b) => a.position - b.position),
    };
  }
  async recentRuns() {
    return this.runs.map((run) => ({ run, agentName: 'Agent', skillName: null }));
  }
  async agentSummaries() {
    return [];
  }
  async skillSummaries() {
    return [];
  }
  // unused by the run service
  async insertCase(): Promise<never> { throw new Error('n/a'); }
  async getCaseBySourceFinding() { return undefined; }
  async listCases() { return []; }
  async updateCase() { return undefined; }
  async deleteCase() { return false; }
}

export type Script = (call: number, req: StructuredRequest<unknown>) => Promise<{ findings?: Finding[]; cost?: number | null }>;

/** LLMProvider whose completeStructured is driven by a script; records every request. */
export class ScriptedLLM implements LLMProvider {
  readonly id = 'openai' as const;
  calls: StructuredRequest<unknown>[] = [];
  constructor(private script: Script = async () => ({ findings: [finding()] })) {}
  async listModels() { return []; }
  async complete(): Promise<never> { throw new Error('unexpected complete()'); }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push(req as StructuredRequest<unknown>);
    const out = await this.script(this.calls.length, req as StructuredRequest<unknown>);
    const data = { verdict: 'comment', summary: 's', score: 80, findings: out.findings ?? [] };
    return {
      data: (req.schema as { parse(x: unknown): T }).parse(data),
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: out.cost === undefined ? 0.01 : out.cost,
      raw: JSON.stringify(data),
      attempts: 1,
    };
  }
}

export interface HarnessOpts {
  llm?: LLMProvider;
  llmThrows?: boolean;
  skills?: { name: string; body: string; enabled?: boolean }[];
  agentExists?: boolean;
  /** Skill under eval (skill runs); omit for none. */
  skill?: { body: string; name?: string; version?: number };
  /** Workspace `skill_eval` feature-model override; omit for the registry default. */
  skillEval?: { provider: string; model: string };
}

export function makeContainer(opts: HarnessOpts = {}) {
  const llm = opts.llm ?? new ScriptedLLM();
  const agent = {
    id: AGENT, workspaceId: WS, name: 'Agent', version: 3, systemPrompt: 'be careful',
    provider: 'openai', model: 'gpt-x', strategy: 'single-pass',
  };
  const container = {
    agentsRepo: {
      getById: async (ws: string, id: string) =>
        opts.agentExists === false || ws !== WS || id !== AGENT ? undefined : agent,
      linkedSkills: async () =>
        (opts.skills ?? []).map((s, order) => ({
          order,
          skill: { name: s.name, body: s.body, enabled: s.enabled ?? true, type: 'rule', source: 'local', contextDocPaths: [] },
        })),
    },
    skillsRepo: {
      getById: async (ws: string, id: string) =>
        opts.skill && ws === WS && id === SKILL
          ? { id: SKILL, workspaceId: WS, name: opts.skill.name ?? 'sec-skill', version: opts.skill.version ?? 2,
              body: opts.skill.body, type: 'rule', source: 'local', contextDocPaths: [] }
          : undefined,
    },
    // resolveFeatureModel reads `settings` rows: select().from().where()
    db: {
      select: () => ({
        from: () => ({
          where: async () =>
            opts.skillEval ? [{ key: 'feature_models', value: { skill_eval: opts.skillEval } }] : [],
        }),
      }),
    },
    llm: async () => {
      if (opts.llmThrows) throw new ConfigError('OPENAI_API_KEY is not configured');
      return llm;
    },
  } as unknown as Container;
  return { container, llm };
}

export const logSink = () => {
  const entries: { obj: Record<string, unknown>; msg: string }[] = [];
  return { entries, info: (obj: object, msg: string) => void entries.push({ obj: obj as never, msg }) };
};
