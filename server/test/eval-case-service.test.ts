import { describe, it, expect, beforeEach } from 'vitest';
import { EvalCaseService } from '../src/modules/evals/case-service.js';
import type { EvalStore, EvalCaseRow, InsertEvalCase, UpdateEvalCase } from '../src/modules/evals/repository.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';

const WS = 'ws-1';
const DIFF =
  'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,3 +1,4 @@\n one\n+two\n three\n+four';
const BINARY = 'diff --git a/src/a.ts b/src/a.ts\nBinary files a/src/a.ts and b/src/a.ts differ';

class MemStore implements EvalStore {
  cases = new Map<string, EvalCaseRow>();
  liveAgents = new Set<string>();
  private n = 0;
  private visible(ws: string, c?: EvalCaseRow) {
    return c && c.workspaceId === ws && this.liveAgents.has(c.ownerId) ? c : undefined;
  }
  async insertCase(v: InsertEvalCase) {
    const ex = [...this.cases.values()].find((c) => c.sourceFindingId === v.sourceFindingId);
    if (ex) return { row: ex, created: false };
    const now = new Date();
    const row = { id: `case-${++this.n}`, createdAt: now, updatedAt: now, ...v } as unknown as EvalCaseRow;
    this.cases.set(row.id, row);
    return { row, created: true };
  }
  async getCase(ws: string, id: string) {
    return this.visible(ws, this.cases.get(id));
  }
  async getCaseBySourceFinding(ws: string, fid: string) {
    return this.visible(ws, [...this.cases.values()].find((c) => c.sourceFindingId === fid));
  }
  async listCases(ws: string, agentId: string) {
    return [...this.cases.values()]
      .filter((c) => c.workspaceId === ws && c.ownerId === agentId)
      .map((row) => ({ row, latest: null }));
  }
  async updateCase(ws: string, id: string, patch: UpdateEvalCase) {
    const c = this.cases.get(id);
    if (!c || c.workspaceId !== ws) return undefined;
    const next = { ...c, ...patch, updatedAt: new Date() } as EvalCaseRow;
    this.cases.set(id, next);
    return next;
  }
  async deleteCase(ws: string, id: string) {
    const c = this.cases.get(id);
    return c?.workspaceId === ws ? this.cases.delete(id) : false;
  }
  confirmedCasesForRun = async () => [];
  countConfirmed = async () => 0;
  insertRun = async () => { throw new Error('unused'); };
  insertResult = async () => {};
  insertSkippedResults = async () => {};
  finishRun = async () => {};
  failRun = async () => {};
  activeRun = async () => undefined;
  insertRunIfIdle = async () => { throw new Error('unused'); };
  listRuns = async () => [];
  getRun = async () => undefined;
  recentRuns = async () => [];
  agentSummaries = async () => [];
}

interface Setup {
  svc: EvalCaseService;
  store: MemStore;
  llm: MockLLMProvider;
  state: { finding: Record<string, unknown>; review: Record<string, unknown>; pull: Record<string, unknown> };
  git: { diff: string };
}

function setup(diff = DIFF): Setup {
  const store = new MemStore();
  store.liveAgents.add('agent-1');
  const llm = new MockLLMProvider();
  const git = { diff };
  const state = {
    finding: {
      id: 'f-1', file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'warning', category: 'bug',
      title: 'Bad thing', acceptedAt: new Date(), dismissedAt: null,
    },
    review: { agentId: 'agent-1' },
    pull: { id: 'pr-1', workspaceId: WS, repoId: 'repo-1', number: 7, title: 'T', author: 'al', base: 'main', headSha: 'x', body: 'body' },
  };
  const container = {
    reviewRepo: {
      findingContext: async (id: string) => (id === 'f-1' ? { ...state } : undefined),
      getRepo: async () => ({ owner: 'o', name: 'r', fullName: 'o/r' }),
      getPrFiles: async () => [],
    },
    get git() {
      return new MockGitClient({ diff: git.diff });
    },
    agentsRepo: {
      getById: async (ws: string, id: string) => (ws === WS && store.liveAgents.has(id) ? { id, name: 'Agent One' } : undefined),
    },
    llm: () => llm,
  };
  return { svc: new EvalCaseService(container as never, store), store, llm, state, git };
}

const code = async (p: Promise<unknown>) => p.then(() => null, (e) => ({ code: e.code, status: e.statusCode, msg: e.message }));

describe('EvalCaseService', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('test_preview_persists_nothing', async () => {
    const p = await s.svc.preview(WS, 'f-1');
    expect(p.expectation).toBe('must_find');
    expect(p.name).toBe('bug: src/a.ts:2');
    expect(p.input_meta.description).toBe('body');
    expect(s.store.cases.size).toBe(0);
    expect(s.llm.calls.length).toBe(0);
  });

  it('test_accepted_creates_must_find_confirmed', async () => {
    const r = await s.svc.create(WS, 'f-1', {});
    expect(r.created).toBe(true);
    expect(r.case.expectation).toBe('must_find');
    expect(r.case.status).toBe('confirmed');
    const row = [...s.store.cases.values()][0]!;
    expect(row.expectedOutput).toEqual({
      severity: 'warning', category: 'bug', title: 'Bad thing', file: 'src/a.ts', start_line: 2, end_line: 2,
    });
    expect(s.llm.calls.length).toBe(0);
  });

  it('test_dismissed_creates_must_not_flag_draft', async () => {
    Object.assign(s.state.finding, { acceptedAt: null, dismissedAt: new Date() });
    const r = await s.svc.create(WS, 'f-1', { name: 'custom', notes: 'n' });
    expect(r.case.expectation).toBe('must_not_flag');
    expect(r.case.status).toBe('draft');
    expect(r.case.name).toBe('custom');
    expect([...s.store.cases.values()][0]!.expectedOutput).toEqual([]);
  });

  it('test_undecided_422', async () => {
    Object.assign(s.state.finding, { acceptedAt: null });
    expect(await code(s.svc.create(WS, 'f-1', {}))).toMatchObject({ code: 'finding_undecided', status: 422 });
    expect(s.store.cases.size).toBe(0);
  });

  it('test_no_agent_422', async () => {
    s.state.review.agentId = null;
    expect(await code(s.svc.preview(WS, 'f-1'))).toMatchObject({ code: 'finding_has_no_agent', status: 422 });
  });

  it('test_diff_unavailable_422', async () => {
    s.git.diff = 'diff --git a/src/other.ts b/src/other.ts\n--- a/src/other.ts\n+++ b/src/other.ts\n@@ -1 +1 @@\n-a\n+b';
    expect(await code(s.svc.preview(WS, 'f-1'))).toMatchObject({ code: 'diff_unavailable', status: 422 });
    s.git.diff = BINARY;
    expect(await code(s.svc.preview(WS, 'f-1'))).toMatchObject({ code: 'diff_unavailable', status: 422 });
  });

  it('test_fragment_too_large_422_no_truncation', async () => {
    const big = 'x'.repeat(70_000);
    s.git.diff = `diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n one\n+${big}`;
    const e = await code(s.svc.create(WS, 'f-1', {}));
    expect(e).toMatchObject({ code: 'fragment_too_large', status: 422 });
    expect(e!.msg).not.toContain('xxxx');
    expect(s.store.cases.size).toBe(0);
  });

  it('test_idempotent_created_false', async () => {
    const a = await s.svc.create(WS, 'f-1', {});
    const b = await s.svc.create(WS, 'f-1', { name: 'ignored' });
    expect(b.created).toBe(false);
    expect(b.case.id).toBe(a.case.id);
    expect(b.case.name).toBe(a.case.name);
    expect(s.store.cases.size).toBe(1);
  });

  it('test_invalid_range_422', async () => {
    for (const [start_line, end_line] of [[0, 3], [10, 5], [50, 60]] as const) {
      expect(await code(s.svc.create(WS, 'f-1', { start_line, end_line }))).toMatchObject({
        code: 'invalid_range',
        status: 422,
      });
    }
    expect(s.store.cases.size).toBe(0);
  });

  it('test_snapshot_immutable_after_pr_change', async () => {
    const a = await s.svc.create(WS, 'f-1', {});
    s.state.pull.title = 'changed';
    s.state.finding.title = 'changed';
    s.git.diff = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-z\n+y';
    const b = await s.svc.get(WS, a.case.id);
    expect(b.input_diff).toBe(a.case.input_diff);
    expect(b.input_meta).toEqual(a.case.input_meta);
    expect((b.input_meta as { title: string }).title).toBe('T');
    expect((b.expected_output as { title: string }).title).toBe('Bad thing');
  });

  it('test_confirm_draft_bumps_updated_at', async () => {
    Object.assign(s.state.finding, { acceptedAt: null, dismissedAt: new Date() });
    const a = await s.svc.create(WS, 'f-1', {});
    await new Promise((r) => setTimeout(r, 5));
    const b = await s.svc.update(WS, a.case.id, { status: 'confirmed' });
    expect(b.status).toBe('confirmed');
    expect(b.updated_at > a.case.updated_at).toBe(true);
    // expectation of a confirmed case is locked; range is re-validated
    expect(await code(s.svc.update(WS, a.case.id, { expectation: 'must_find' }))).toMatchObject({
      code: 'validation_error',
      status: 422,
    });
    expect(await code(s.svc.update(WS, a.case.id, { start_line: 99, end_line: 100 }))).toMatchObject({
      code: 'invalid_range',
    });
  });

  it('test_patch_ignores_input_diff', async () => {
    const a = await s.svc.create(WS, 'f-1', {});
    const body = { name: 'renamed', input_diff: 'EVIL', source_finding_id: 'x' } as never;
    const b = await s.svc.update(WS, a.case.id, body);
    expect(b.name).toBe('renamed');
    expect(b.input_diff).toBe(a.case.input_diff);
    expect(b.source_finding_id).toBe('f-1');
  });

  it('test_foreign_workspace_404', async () => {
    const a = await s.svc.create(WS, 'f-1', {});
    expect(await code(s.svc.preview('ws-other', 'f-1'))).toMatchObject({ code: 'finding_not_found', status: 404 });
    expect(await code(s.svc.preview(WS, 'nope'))).toMatchObject({ code: 'finding_not_found', status: 404 });
    expect(await code(s.svc.get('ws-other', a.case.id))).toMatchObject({ code: 'case_not_found', status: 404 });
    expect(await code(s.svc.list('ws-other', 'agent-1'))).toMatchObject({ code: 'agent_not_found', status: 404 });
  });

  it('test_case_of_deleted_agent_404', async () => {
    const a = await s.svc.create(WS, 'f-1', {});
    s.store.liveAgents.delete('agent-1');
    for (const call of [
      s.svc.get(WS, a.case.id),
      s.svc.update(WS, a.case.id, { name: 'x' }),
      s.svc.delete(WS, a.case.id),
    ]) {
      expect(await code(call)).toMatchObject({ code: 'case_not_found', status: 404 });
    }
    expect(await code(s.svc.list(WS, 'agent-1'))).toMatchObject({ code: 'agent_not_found', status: 404 });
    expect(s.store.cases.size).toBe(1);
  });

  it('delete removes the case', async () => {
    const a = await s.svc.create(WS, 'f-1', {});
    await s.svc.delete(WS, a.case.id);
    expect(s.store.cases.size).toBe(0);
  });
});
