import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, count } from 'drizzle-orm';
import type { LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import {
  EvalCaseList,
  EvalCaseRecord,
  EvalDryRunResult,
  EvalSkillSummaryList,
  EvalSuiteRunDetail,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const HUNK = '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
const HUNK2 = '@@ -10,3 +10,5 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n+  other: 1,\n   redisUrl: x,';
const head = 'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n';
const DIFF = head + HUNK;
const DIFF2 = head + HUNK2;
const SKILL_MODEL = 'gpt-4.1-mini';
const MISSING = '00000000-0000-4000-8000-000000000000';

/** LLM that always reports one finding at src/config.ts:11; can be blocked on a given call. */
class GatedLLM implements LLMProvider {
  readonly id = 'openai' as const;
  calls = 0;
  models: string[] = [];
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
    this.models.push(req.model);
    await this.gates.get(n);
    const data = {
      verdict: 'comment',
      summary: 's',
      score: 80,
      findings: [
        {
          id: 'x', severity: 'WARNING', category: 'bug', title: 'Hardcoded key', file: 'src/config.ts',
          start_line: 11, end_line: 11, rationale: 'because', confidence: 0.9,
        },
      ],
    };
    return {
      data: (req.schema as { parse(x: unknown): T }).parse(data),
      model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.0001, raw: JSON.stringify(data), attempts: 1,
    };
  }
}

d('eval amendment-2 API (Testcontainers pg)', () => {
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

  async function setup() {
    llm = new GatedLLM();
    await app?.close();
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), llm: { openai: llm } },
    });
    const n = seq++;
    const mkAgent = async () =>
      (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name: `A2 agent ${n}-${seq++}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
        })
      ).json();
    const mkSkill = async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: `a2-skill-${n}-${seq++}`, description: 'd', body: 'Flag hardcoded secrets.' },
      });
      expect(res.statusCode).toBe(201);
      return res.json();
    };
    const agent = await mkAgent();
    const skill = await mkSkill();
    // skill runs/dry-runs use the skill_eval feature model; point it at the fake openai provider
    const put = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { skill_eval: { provider: 'openai', model: SKILL_MODEL } } },
    });
    expect(put.statusCode).toBe(200);

    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `a2-${n}`, fullName: `acme/a2-${n}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 1, title: 'Add key', author: 'bob', branch: 'b',
        base: 'main', headSha: 'x', additions: 1, deletions: 0, filesCount: 1, status: 'needs_review', body: 'desc',
      })
      .returning();
    await db.insert(t.prFiles).values({ prId: pr!.id, path: 'src/config.ts', additions: 1, deletions: 0, patch: HUNK });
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
    return { agent, skill, mkAgent, mkSkill, mkFinding };
  }

  const manualBody = (over: Record<string, unknown> = {}) => ({
    name: 'manual case', input_diff: DIFF, expectation: 'must_find', start_line: 11, end_line: 11, ...over,
  });
  const mkManual = async (kind: 'agent' | 'skill', id: string, over: Record<string, unknown> = {}) => {
    const res = await app.inject({ method: 'POST', url: `/${kind}s/${id}/eval-cases`, payload: manualBody(over) });
    expect(res.statusCode).toBe(201);
    return EvalCaseRecord.parse(res.json());
  };
  const getRun = async (id: string) => {
    const res = await app.inject({ method: 'GET', url: `/eval-runs/${id}` });
    expect(res.statusCode).toBe(200);
    return EvalSuiteRunDetail.parse(res.json());
  };
  const waitRun = async (id: string) => {
    const start = Date.now();
    for (;;) {
      const r = await getRun(id);
      if (r.status !== 'running') return r;
      if (Date.now() - start > 30_000) throw new Error(`timeout waiting for run ${id}`);
      await new Promise((res) => setTimeout(res, 25));
    }
  };
  const tally = async () => [
    (await db.select({ c: count() }).from(t.evalCases))[0]!.c,
    (await db.select({ c: count() }).from(t.evalRuns))[0]!.c,
    (await db.select({ c: count() }).from(t.evalRunResults))[0]!.c,
  ];

  it('test_dry_run_one_call_and_row_counts_unchanged (AC-57, AC-58)', async () => {
    const s = await setup();
    const f = await s.mkFinding('accepted');
    const before = await tally();
    const calls0 = llm.calls;
    const targets = [
      [`/findings/${f.id}/eval-case/dry-run`, {}],
      [`/agents/${s.agent.id}/eval-cases/dry-run`, manualBody()],
      [`/skills/${s.skill.id}/eval-cases/dry-run`, manualBody()],
    ] as const;
    for (const [url, payload] of targets) {
      const res = await app.inject({ method: 'POST', url, payload });
      expect(res.statusCode, url).toBe(200);
      expect(EvalDryRunResult.parse(res.json())).toMatchObject({ calls: 1, passed: true, outcome: 'pass' });
    }
    expect(llm.calls - calls0).toBe(3);
    expect(llm.models.at(-1)).toBe(SKILL_MODEL);
    expect(await tally()).toEqual(before);
  });

  it('test_dry_run_codes_zero_calls (AC-59)', async () => {
    const s = await setup();
    const undecided = await s.mkFinding('none');
    const f = await s.mkFinding('accepted');
    const calls0 = llm.calls;
    const check = async (url: string, payload: object, status: number, code?: string) => {
      const res = await app.inject({ method: 'POST', url, payload });
      expect(res.statusCode, url).toBe(status);
      if (code) expect(res.json().error.code).toBe(code);
    };
    await check(`/findings/${undecided.id}/eval-case/dry-run`, {}, 422, 'finding_undecided');
    await check(`/findings/${f.id}/eval-case/dry-run`, { start_line: 999, end_line: 999 }, 422, 'invalid_range');
    await check(`/agents/${s.agent.id}/eval-cases/dry-run`, manualBody({ start_line: 500, end_line: 500 }), 422, 'invalid_range');
    await check(`/agents/${s.agent.id}/eval-cases/dry-run`, manualBody({ input_diff: 'not a diff' }), 422);
    await check(`/agents/${MISSING}/eval-cases/dry-run`, manualBody(), 404, 'agent_not_found');
    await check(`/skills/${MISSING}/eval-cases/dry-run`, manualBody(), 404, 'skill_not_found');
    await check(`/skills/${s.skill.id}/eval-cases/dry-run`, { name: 'x' }, 422, 'validation_error');
    expect(llm.calls).toBe(calls0);
  });

  it('test_single_case_run_202_one_result_scope_label (AC-62)', async () => {
    const s = await setup();
    const a = await mkManual('agent', s.agent.id, { name: 'one' });
    await mkManual('agent', s.agent.id, { name: 'two' });
    const res = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs`, payload: { case_id: a.id } });
    expect(res.statusCode).toBe(202);
    const run = await waitRun(res.json().run_id);
    expect(run.scope).toBe('single_case');
    expect(run.results).toHaveLength(1);
    expect(run.results[0]!.case_id).toBe(a.id);
    expect(llm.calls).toBe(1);
    const all = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` });
    expect((await waitRun(all.json().run_id)).scope).toBe('all');
  });

  it('test_single_case_draft_422_foreign_404_running_409 (AC-63)', async () => {
    const s = await setup();
    const other = await s.mkAgent();
    const draftF = await s.mkFinding('dismissed');
    const f = await s.mkFinding('accepted');
    const draftId = (await app.inject({ method: 'POST', url: `/findings/${draftF.id}/eval-case`, payload: {} })).json().case.id;
    const confirmedId = (await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case`, payload: {} })).json().case.id;
    const url = `/agents/${s.agent.id}/eval-runs`;
    const calls0 = llm.calls;
    const draft = await app.inject({ method: 'POST', url, payload: { case_id: draftId } });
    expect(draft.statusCode).toBe(422);
    expect(draft.json().error.code).toBe('case_not_confirmed');
    const foreign = await app.inject({ method: 'POST', url: `/agents/${other.id}/eval-runs`, payload: { case_id: confirmedId } });
    expect(foreign.statusCode).toBe(404);
    expect(llm.calls).toBe(calls0);
    const release = llm.gateOn(llm.calls + 1);
    const first = await app.inject({ method: 'POST', url });
    expect(first.statusCode).toBe(202);
    const busy = await app.inject({ method: 'POST', url, payload: { case_id: confirmedId } });
    expect(busy.statusCode).toBe(409);
    release();
    await waitRun(first.json().run_id);
  });

  it('test_manual_case_create_confirmed_both_kinds (AC-67)', async () => {
    const s = await setup();
    for (const [kind, id] of [['agent', s.agent.id], ['skill', s.skill.id]] as const) {
      for (const expectation of ['must_find', 'must_not_flag'] as const) {
        const c = await mkManual(kind, id, { expectation, name: `${kind}-${expectation}` });
        expect(c).toMatchObject({ origin: 'manual', status: 'confirmed', expectation, source_finding_id: null });
      }
    }
    const bad = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-cases`, payload: manualBody({ start_line: 500, end_line: 500 }) });
    expect(bad.statusCode).toBe(422);
    const missing = await app.inject({ method: 'POST', url: `/skills/${MISSING}/eval-cases`, payload: manualBody() });
    expect(missing.statusCode).toBe(404);
  });

  it('test_patch_manual_diff_new_dataset_version_next_run (AC-68)', async () => {
    const s = await setup();
    const c = await mkManual('agent', s.agent.id);
    const run1 = await waitRun(
      (await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` })).json().run_id,
    );
    const patched = await app.inject({ method: 'PATCH', url: `/eval-cases/${c.id}`, payload: { input_diff: DIFF2 } });
    expect(patched.statusCode).toBe(200);
    expect(EvalCaseRecord.parse(patched.json()).input_diff).toBe(DIFF2);
    const run2 = await waitRun(
      (await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs` })).json().run_id,
    );
    expect(run2.dataset_version).not.toBe(run1.dataset_version);
    // finding-derived cases ignore input_diff
    const f = await s.mkFinding('accepted');
    const fc = (await app.inject({ method: 'POST', url: `/findings/${f.id}/eval-case`, payload: {} })).json().case;
    const ignored = await app.inject({ method: 'PATCH', url: `/eval-cases/${fc.id}`, payload: { input_diff: DIFF2 } });
    expect(ignored.statusCode).toBe(200);
    expect(ignored.json().input_diff).toBe(fc.input_diff);
  });

  it('test_skill_run_2_calls_per_case_arms_persisted (AC-71, AC-73)', async () => {
    const s = await setup();
    await mkManual('skill', s.skill.id, { name: 'a' });
    await mkManual('skill', s.skill.id, { name: 'b', expectation: 'must_not_flag' });
    const res = await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` });
    expect(res.statusCode).toBe(202);
    const run = await waitRun(res.json().run_id);
    expect(llm.calls).toBe(4);
    expect(run.owner_kind).toBe('skill');
    expect(run.skill_id).toBe(s.skill.id);
    expect(run.arms).not.toBeNull();
    expect(run.results).toHaveLength(4);
    expect(run.results.filter((r) => r.arm === 'control')).toHaveLength(2);
    expect(run.results.filter((r) => r.arm === 'treatment')).toHaveLength(2);
    const list = await app.inject({ method: 'GET', url: `/skills/${s.skill.id}/eval-runs` });
    expect(list.json().runs.map((r: { id: string }) => r.id)).toEqual([run.id]);
  });

  it('test_skill_run_model_follows_skill_eval_setting (AC-72)', async () => {
    const s = await setup();
    await mkManual('skill', s.skill.id);
    const run = await waitRun(
      (await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` })).json().run_id,
    );
    expect(run.model).toBe(SKILL_MODEL);
    expect(run.skill_config?.model).toBe(SKILL_MODEL);
    expect(new Set(llm.models)).toEqual(new Set([SKILL_MODEL]));
    const empty = await s.mkSkill();
    const none = await app.inject({ method: 'POST', url: `/skills/${empty.id}/eval-runs` });
    expect(none.statusCode).toBe(422);
    expect(none.json().error.code).toBe('no_confirmed_cases');
  });

  it('test_skill_run_partial_case_cap_and_409 (AC-75)', async () => {
    const s = await setup();
    for (let i = 0; i < 51; i++) await mkManual('skill', s.skill.id, { name: `c${i}` });
    const release = llm.gateOn(1);
    const first = await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` });
    expect(first.statusCode).toBe(202);
    const second = await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('eval_run_in_progress');
    release();
    const run = await waitRun(first.json().run_id);
    expect(run.status).toBe('partial');
    expect(run.status_reason).toBe('case_cap');
    expect(llm.calls).toBe(100);
    expect(run.results.filter((r) => r.outcome === 'skipped').length).toBe(2);
  }, 60_000);

  it('test_agent_routes_exclude_skill_cases_and_vice_versa (AC-76)', async () => {
    const s = await setup();
    const a = await mkManual('agent', s.agent.id, { name: 'agent-only' });
    const k = await mkManual('skill', s.skill.id, { name: 'skill-only' });
    const agentList = EvalCaseList.parse((await app.inject({ method: 'GET', url: `/agents/${s.agent.id}/eval-cases` })).json());
    const skillList = EvalCaseList.parse((await app.inject({ method: 'GET', url: `/skills/${s.skill.id}/eval-cases` })).json());
    expect(agentList.cases.map((c) => c.id)).toEqual([a.id]);
    expect(skillList.cases.map((c) => c.id)).toEqual([k.id]);
    // a skill case is not runnable as a single-case agent run
    const cross = await app.inject({ method: 'POST', url: `/agents/${s.agent.id}/eval-runs`, payload: { case_id: k.id } });
    expect(cross.statusCode).toBe(404);
    // an agent id is not a skill
    expect((await app.inject({ method: 'GET', url: `/skills/${s.agent.id}/eval-cases` })).statusCode).toBe(404);
  });

  it('test_skill_delete_cascades_runs_cases_404 (AC-76)', async () => {
    const s = await setup();
    await mkManual('skill', s.skill.id);
    const run = await waitRun(
      (await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` })).json().run_id,
    );
    const del = await app.inject({ method: 'DELETE', url: `/skills/${s.skill.id}` });
    expect(del.statusCode).toBeLessThan(300);
    expect((await app.inject({ method: 'GET', url: `/eval-runs/${run.id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/skills/${s.skill.id}/eval-cases` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/skills/${s.skill.id}/eval-runs` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` })).statusCode).toBe(404);
  });

  it('test_eval_skills_summary (AC-77)', async () => {
    const s = await setup();
    await mkManual('skill', s.skill.id);
    await mkManual('skill', s.skill.id, { name: 'second' });
    await waitRun((await app.inject({ method: 'POST', url: `/skills/${s.skill.id}/eval-runs` })).json().run_id);
    const res = await app.inject({ method: 'GET', url: '/eval-skills' });
    expect(res.statusCode).toBe(200);
    const row = EvalSkillSummaryList.parse(res.json()).skills.find((x) => x.skill_id === s.skill.id);
    expect(row).toMatchObject({ cases_total: 2, confirmed_total: 2, runs_total: 1 });
    expect(row!.latest_run?.owner_kind).toBe('skill');
    const agents = await app.inject({ method: 'GET', url: '/eval-agents' });
    expect(agents.json().agents.some((a: { agent_id: string }) => a.agent_id === s.skill.id)).toBe(false);
  });
});
