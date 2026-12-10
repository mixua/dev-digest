import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, count } from 'drizzle-orm';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import {
  EvalCaseList,
  EvalCaseRecord,
  EvalSuiteRunDetail,
  CreateEvalCaseResponse,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PATCH = '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
const MISSING = '00000000-0000-4000-8000-000000000000';

/** LLM whose completeStructured can be blocked on a given call number. */
class GatedLLM implements LLMProvider {
  readonly id = 'openai' as const;
  calls = 0;
  private gates = new Map<number, Promise<void>>();
  gateOn(n: number): () => void {
    let release!: () => void;
    this.gates.set(n, new Promise<void>((r) => (release = r)));
    return release;
  }
  async listModels() {
    return [];
  }
  async complete(): Promise<never> {
    throw new Error('unexpected complete()');
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const n = ++this.calls;
    await this.gates.get(n);
    const data = {
      verdict: 'comment',
      summary: 's',
      score: 80,
      findings: [
        {
          id: 'x',
          severity: 'WARNING',
          category: 'bug',
          title: 'Hardcoded key',
          file: 'src/config.ts',
          start_line: 11,
          end_line: 11,
          rationale: 'because',
          confidence: 0.9,
        },
      ],
    };
    return {
      data: (req.schema as { parse(x: unknown): T }).parse(data),
      model: req.model,
      tokensIn: 10,
      tokensOut: 5,
      costUsd: 0.001,
      raw: JSON.stringify(data),
      attempts: 1,
    };
  }
}

d('eval suite API (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let workspaceId: string;
  let llm: GatedLLM;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  /** Fresh agent + repo/PR/review per test; LLM is a fresh GatedLLM. */
  async function setup() {
    llm = new GatedLLM();
    await app?.close();
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), llm: { openai: llm } },
    });
    const n = seq++;
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: `Eval agent ${n}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `ev-${n}`, fullName: `acme/ev-${n}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 1, title: 'Add key', author: 'bob', branch: 'b',
        base: 'main', headSha: 'x', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: 'desc',
      })
      .returning();
    await db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0, patch: PATCH });
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr!.id, agentId: agent.id, kind: 'review', verdict: 'comment', summary: 's', score: 80, model: 'gpt-4.1' })
      .returning();

    const mkFinding = async (decision: 'accepted' | 'dismissed' | 'none') => {
      const [f] = await db
        .insert(t.findings)
        .values({
          reviewId: review!.id, file: 'src/config.ts', startLine: 11, endLine: 11, severity: 'WARNING',
          category: 'bug', title: 'Hardcoded key', rationale: 'r', confidence: 0.9,
          acceptedAt: decision === 'accepted' ? new Date() : null,
          dismissedAt: decision === 'dismissed' ? new Date() : null,
        })
        .returning();
      return f!;
    };
    /** Accepted finding → confirmed case via the API. */
    const mkCase = async () => {
      const f = await mkFinding('accepted');
      const res = await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case`, payload: {} });
      expect(res.statusCode).toBe(201);
      return { finding: f, case: CreateEvalCaseResponse.parse(res.json()).case };
    };
    return { agent, pr: pr!, review: review!, mkFinding, mkCase };
  }

  const getRun = async (id: string) => {
    const res = await app.inject({ method: 'GET', url: `/eval-runs/${id}` });
    expect(res.statusCode).toBe(200);
    return EvalSuiteRunDetail.parse(res.json());
  };
  const waitRun = async (id: string, pred: (r: EvalSuiteRunDetail) => boolean) => {
    const start = Date.now();
    for (;;) {
      const r = await getRun(id);
      if (pred(r)) return r;
      if (Date.now() - start > 10_000) throw new Error(`timeout waiting for run ${id} (status ${r.status})`);
      await new Promise((res) => setTimeout(res, 25));
    }
  };
  const waitLlmCalls = async (n: number) => {
    const start = Date.now();
    while (llm.calls < n) {
      if (Date.now() - start > 10_000) throw new Error('timeout waiting for LLM calls');
      await new Promise((res) => setTimeout(res, 10));
    }
  };
  const caseCount = async () => (await db.select({ c: count() }).from(t.evalCases))[0]!.c;

  it('test_accepted_201_must_find_confirmed (AC-3)', async () => {
    const s = await setup();
    const f = await s.mkFinding('accepted');
    const before = await caseCount();
    const pre = await app.inject({ method: 'GET', url: `/findings/${f.id}/eval-case/preview` });
    expect(pre.statusCode).toBe(200);
    expect(pre.json().expectation).toBe('must_find');
    expect(await caseCount()).toBe(before);
    const res = await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case`, payload: {} });
    expect(res.statusCode).toBe(201);
    const body = CreateEvalCaseResponse.parse(res.json());
    expect(body.created).toBe(true);
    expect(body.case).toMatchObject({ expectation: 'must_find', status: 'confirmed', source_finding_id: f.id });
  });

  it('test_dismissed_draft_then_confirm (AC-4, AC-14)', async () => {
    const s = await setup();
    const f = await s.mkFinding('dismissed');
    const res = await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case`, payload: {} });
    expect(res.statusCode).toBe(201);
    const c = CreateEvalCaseResponse.parse(res.json()).case;
    expect(c).toMatchObject({ expectation: 'must_not_flag', status: 'draft' });
    const patched = await app.inject({ method: 'PATCH', url: `/eval-cases/${c.id}`, payload: { status: 'confirmed' } });
    expect(patched.statusCode).toBe(200);
    expect(EvalCaseRecord.parse(patched.json()).status).toBe('confirmed');
    const bad = await app.inject({ method: 'PATCH', url: `/eval-cases/${c.id}`, payload: { status: 'draft' } });
    expect(bad.statusCode).toBe(422);
    const flip = await app.inject({ method: 'PATCH', url: `/eval-cases/${c.id}`, payload: { expectation: 'must_find' } });
    expect(flip.statusCode).toBe(422);
  });

  it('test_undecided_422_no_row (AC-5)', async () => {
    const s = await setup();
    const f = await s.mkFinding('none');
    const before = await caseCount();
    for (const [method, url] of [
      ['GET', `/findings/${f.id}/eval-case/preview`],
      ['POST', `/findings/${f.id}/eval-case`],
    ] as const) {
      const res = await app.inject({ method, url, ...(method === 'POST' ? { payload: {} } : {}) });
      expect(res.statusCode).toBe(422);
      expect(res.json().error.code).toBe('finding_undecided');
    }
    expect(await caseCount()).toBe(before);
  });

  it('test_idempotent_200_created_false_and_raw_duplicate_rejected (AC-9)', async () => {
    const s = await setup();
    const f = await s.mkFinding('accepted');
    const url = `/findings/${f.id}/eval-case`;
    const first = await app.inject({ method: 'POST', url, payload: {} });
    const second = await app.inject({ method: 'POST', url, payload: {} });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json().created).toBe(false);
    expect(second.json().case.id).toBe(first.json().case.id);
    const rows = await db.select().from(t.evalCases).where(eq(t.evalCases.sourceFindingId, f.id));
    expect(rows).toHaveLength(1);
    await expect(
      db.insert(t.evalCases).values({
        workspaceId, ownerKind: 'agent', ownerId: s.agent.id, name: 'dup', sourceFindingId: f.id,
      }),
    ).rejects.toThrow();
  });

  it('test_case_unchanged_after_pr_and_finding_update (AC-11)', async () => {
    const s = await setup();
    const { finding, case: c } = await s.mkCase();
    await db.update(t.prFiles).set({ patch: '@@ -1,1 +1,1 @@\n+changed' }).where(eq(t.prFiles.prId, s.pr.id));
    await db.update(t.pullRequests).set({ title: 'Renamed', body: 'new' }).where(eq(t.pullRequests.id, s.pr.id));
    await db.update(t.findings).set({ title: 'Edited', startLine: 12, endLine: 12 }).where(eq(t.findings.id, finding.id));
    const after = EvalCaseRecord.parse((await app.inject({ method: 'GET', url: `/eval-cases/${c.id}` })).json());
    expect(after.input_diff).toBe(c.input_diff);
    expect(after.input_meta).toEqual(c.input_meta);
    expect(after.start_line).toBe(c.start_line);
    expect(after.name).toBe(c.name);
  });

  it('test_delete_case_keeps_run_result_snapshot (AC-16)', async () => {
    const s = await setup();
    const { case: c } = await s.mkCase();
    const start = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    const runId = start.json().run_id;
    await waitRun(runId, (r) => r.status !== 'running');
    const del = await app.inject({ method: 'DELETE', url: `/eval-cases/${c.id}` });
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ ok: true });
    const run = await getRun(runId);
    expect(run.results).toHaveLength(1);
    expect(run.results[0]!.case_id).toBeNull();
    expect(run.results[0]!.case_snapshot.name).toBe(c.name);
    expect((await app.inject({ method: 'GET', url: `/eval-cases/${c.id}` })).statusCode).toBe(404);
  });

  it('test_start_202_then_poll_completed_no_product_rows (AC-19, AC-31)', async () => {
    const s = await setup();
    await s.mkCase();
    const tally = async () => [
      (await db.select({ c: count() }).from(t.reviews))[0]!.c,
      (await db.select({ c: count() }).from(t.findings))[0]!.c,
      (await db.select({ c: count() }).from(t.agentRuns))[0]!.c,
    ];
    const before = await tally();
    const start = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    expect(start.statusCode).toBe(202);
    expect(start.json()).toEqual({ run_id: expect.any(String), status: 'running' });
    const run = await waitRun(start.json().run_id, (r) => r.status !== 'running');
    expect(run.status).toBe('completed');
    expect(run.results).toHaveLength(1);
    expect(run.results[0]!.outcome).toBe('pass');
    expect(await tally()).toEqual(before);
    const list = await app.inject({ method: 'GET', url: `/agents/${s.agent.id}/eval-runs` });
    expect(list.json().runs.map((r: { id: string }) => r.id)).toContain(run.id);
    const recent = await app.inject({ method: 'GET', url: '/eval-runs?limit=5' });
    expect(recent.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/eval-runs?limit=0' })).statusCode).toBe(422);
    const agents = await app.inject({ method: 'GET', url: '/eval-agents' });
    expect(agents.statusCode).toBe(200);
    expect(agents.json().agents.some((a: { agent_id: string }) => a.agent_id === s.agent.id)).toBe(true);
  });

  it('test_second_start_409 (AC-28)', async () => {
    const s = await setup();
    await s.mkCase();
    const release = llm.gateOn(1);
    const first = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    expect(first.statusCode).toBe(202);
    const second = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('eval_run_in_progress');
    release();
    await waitRun(first.json().run_id, (r) => r.status !== 'running');
  });

  it('test_concurrent_starts_one_202_one_409 (AC-28)', async () => {
    const s = await setup();
    await s.mkCase();
    const release = llm.gateOn(1);
    const url = `/agents/${s.agent.id}/eval-runs`;
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url }),
      app.inject({ method: 'POST', url }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([202, 409]);
    const [{ n }] = await db.select({ n: count() }).from(t.evalRuns).where(eq(t.evalRuns.agentId, s.agent.id));
    expect(n).toBe(1);
    release();
    const ok = a.statusCode === 202 ? a : b;
    await waitRun(ok.json().run_id, (r) => r.status !== 'running');
  });

  const seedRunningRun = async (agentId: string, minutesAgo: number) => {
    const [run] = await db
      .insert(t.evalRuns)
      .values({
        workspaceId, agentId, status: 'running', ranAt: new Date(Date.now() - minutesAgo * 60_000),
        datasetVersion: 'v', model: 'gpt-4.1',
        agentConfig: { agent_version: 1, prompt_version: 'p', system_prompt: 's', provider: 'openai', model: 'gpt-4.1', strategy: 'single-pass', skills: [] },
      })
      .returning();
    return run!;
  };
  const resultRow = (runId: string, caseId: string | null, position: number, outcome: 'pass' | 'skipped', reason?: string) => ({
    runId, caseId, position, outcome, passed: outcome === 'pass', errorReason: reason ?? null,
    caseSnapshot: { name: `c${position}`, expectation: 'must_find', file: 'src/config.ts', start_line: 11, end_line: 11 },
  });

  it('test_stale_running_reads_failed_interrupted (AC-30)', async () => {
    const s = await setup();
    const run = await seedRunningRun(s.agent.id, 17);
    const got = await getRun(run.id);
    expect(got).toMatchObject({ status: 'failed', status_reason: 'interrupted' });
    const [row] = await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, run.id));
    expect(row!.status).toBe('running');
  });

  it('test_progressive_results_visible_during_run (AC-55)', async () => {
    const s = await setup();
    await s.mkCase();
    await s.mkCase();
    await s.mkCase();
    const release = llm.gateOn(2);
    const start = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    const runId = start.json().run_id;
    await waitLlmCalls(2);
    const mid = await waitRun(runId, (r) => r.results.length >= 1);
    expect(mid.status).toBe('running');
    expect(mid.results).toHaveLength(1);
    release();
    const done = await waitRun(runId, (r) => r.status !== 'running');
    expect(done.status).toBe('completed');
    expect(done.results).toHaveLength(3);
  });

  it('test_interrupted_run_keeps_written_results (AC-55)', async () => {
    const s = await setup();
    const run = await seedRunningRun(s.agent.id, 17);
    await db.insert(t.evalRunResults).values([
      resultRow(run.id, null, 1, 'pass'),
      resultRow(run.id, null, 2, 'pass'),
    ]);
    const got = await getRun(run.id);
    expect(got).toMatchObject({ status: 'failed', status_reason: 'interrupted' });
    expect(got.results).toHaveLength(2);
  });

  it('test_case_cap_rows_listed_as_skipped (AC-56)', async () => {
    const s = await setup();
    const { case: c } = await s.mkCase();
    const [run] = await db
      .insert(t.evalRuns)
      .values({
        workspaceId, agentId: s.agent.id, status: 'partial', statusReason: 'case_cap', datasetVersion: 'v', model: 'gpt-4.1',
        agentConfig: { agent_version: 1, prompt_version: 'p', system_prompt: 's', provider: 'openai', model: 'gpt-4.1', strategy: 'single-pass', skills: [] },
      })
      .returning();
    await db.insert(t.evalRunResults).values(resultRow(run!.id, c.id, 51, 'skipped', 'case_cap'));
    const detail = await getRun(run!.id);
    expect(detail.status_reason).toBe('case_cap');
    expect(detail.results[0]).toMatchObject({ outcome: 'skipped', error_reason: 'case_cap' });
    const list = EvalCaseList.parse((await app.inject({ method: 'GET', url: `/agents/${s.agent.id}/eval-cases` })).json());
    expect(list.cases.find((x) => x.id === c.id)!.latest).toMatchObject({ run_id: run!.id, outcome: 'skipped' });
  });

  it('test_agent_delete_cascades_runs_cases_404 (AC-54)', async () => {
    const s = await setup();
    const { case: c } = await s.mkCase();
    const start = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    const runId = start.json().run_id;
    await waitRun(runId, (r) => r.status !== 'running');
    expect((await app.inject({ method: 'DELETE', url: `/agents/${s.agent.id}` })).statusCode).toBe(200);
    expect(await db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, s.agent.id))).toHaveLength(0);
    expect(await db.select().from(t.evalRunResults).where(eq(t.evalRunResults.runId, runId))).toHaveLength(0);
    expect(await db.select().from(t.evalCases).where(eq(t.evalCases.id, c.id))).toHaveLength(1);
    const one = await app.inject({ method: 'GET', url: `/eval-cases/${c.id}` });
    expect(one.statusCode).toBe(404);
    expect(one.json().error.code).toBe('case_not_found');
    const list = await app.inject({ method: 'GET', url: `/agents/${s.agent.id}/eval-cases` });
    expect(list.statusCode).toBe(404);
    expect(list.json().error.code).toBe('agent_not_found');
  });

  it('test_foreign_ids_404_codes (AC-49)', async () => {
    const s = await setup();
    const [other] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [foreign] = await db
      .insert(t.evalCases)
      .values({ workspaceId: other!.id, ownerKind: 'agent', ownerId: s.agent.id, name: 'f' })
      .returning();
    const code = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string) => {
      const res = await app.inject({ method, url, ...(method === 'POST' || method === 'PATCH' ? { payload: {} } : {}) });
      return [res.statusCode, res.json().error?.code];
    };
    expect(await code('GET', `/eval-cases/${MISSING}`)).toEqual([404, 'case_not_found']);
    expect(await code('GET', `/eval-cases/${foreign!.id}`)).toEqual([404, 'case_not_found']);
    expect(await code('PATCH', `/eval-cases/${foreign!.id}`)).toEqual([404, 'case_not_found']);
    expect(await code('DELETE', `/eval-cases/${foreign!.id}`)).toEqual([404, 'case_not_found']);
    expect(await code('GET', `/agents/${MISSING}/eval-cases`)).toEqual([404, 'agent_not_found']);
    expect(await code('GET', `/agents/${MISSING}/eval-runs`)).toEqual([404, 'agent_not_found']);
    expect(await code('POST', `/agents/${MISSING}/eval-runs`)).toEqual([404, 'agent_not_found']);
    expect(await code('GET', `/eval-runs/${MISSING}`)).toEqual([404, 'run_not_found']);
    expect(await code('GET', `/findings/${MISSING}/eval-case/preview`)).toEqual([404, 'finding_not_found']);
    expect(await code('POST', `/findings/${MISSING}/eval-case`)).toEqual([404, 'finding_not_found']);
  });

  it('test_pulls_reviews_carry_eval_case_id (AC-10)', async () => {
    const s = await setup();
    const { finding, case: c } = await s.mkCase();
    const other = await s.mkFinding('none');
    const reviews = (await app.inject({ method: 'GET', url: `/pulls/${s.pr.id}/reviews` })).json();
    const fs: { id: string; eval_case_id: string | null }[] = reviews.flatMap((r: { findings: unknown[] }) => r.findings);
    expect(fs.find((f) => f.id === finding.id)!.eval_case_id).toBe(c.id);
    expect(fs.find((f) => f.id === other.id)!.eval_case_id).toBeNull();
  });
});
