import { describe, expect, it } from 'vitest';
import { EvalRunService } from '../src/modules/evals/run-service.js';
import { DEFAULT_LIMITS } from '../src/modules/evals/run-executor.js';
import { datasetVersion } from '../src/modules/evals/snapshot.js';
import {
  AGENT, MemStore, ScriptedLLM, WS, diffText, finding, logSink, makeCase, makeContainer,
  type HarnessOpts, type Script,
} from './helpers/eval-run-harness.js';

function setup(n: number, script?: Script, opts: HarnessOpts = {}, over: Parameters<typeof makeCase>[1][] = []) {
  const store = new MemStore();
  store.cases = Array.from({ length: n }, (_, i) => makeCase(i + 1, over[i] ?? {}));
  const llm = new ScriptedLLM(script);
  const { container } = makeContainer({ ...opts, llm });
  const log = logSink();
  const clock = { t: 1_000_000 };
  const svc = (limits = DEFAULT_LIMITS) => new EvalRunService(container, store, { now: () => clock.t, limits });
  return { store, llm, container, log, clock, svc };
}

const code = (p: Promise<unknown>) => p.then(() => null, (e) => (e as { code: string; statusCode: number }));

describe('EvalRunService.start pre-checks', () => {
  it('test_provider_not_configured_0_calls (AC-17)', async () => {
    const s = setup(2, undefined, { llmThrows: true });
    const e = await code(s.svc().start(WS, AGENT));
    expect(e).toMatchObject({ code: 'provider_not_configured', statusCode: 422 });
    expect(s.llm.calls).toHaveLength(0);
    expect(s.store.runs).toHaveLength(0);
  });

  it('test_no_confirmed_cases_422_no_run (AC-18)', async () => {
    const s = setup(0);
    expect(await code(s.svc().start(WS, AGENT))).toMatchObject({ code: 'no_confirmed_cases', statusCode: 422 });
    expect(s.store.runs).toHaveLength(0);
    expect(s.llm.calls).toHaveLength(0);
  });

  it('test_foreign_agent_404 (AC-49)', async () => {
    const s = setup(1);
    expect(await code(s.svc().start('other-ws', AGENT))).toMatchObject({ code: 'agent_not_found', statusCode: 404 });
    expect(await code(s.svc().listRuns(WS, 'nope'))).toMatchObject({ code: 'agent_not_found' });
    expect(await code(s.svc().getRun(WS, 'nope'))).toMatchObject({ code: 'run_not_found', statusCode: 404 });
    expect(s.store.runs).toHaveLength(0);
  });

  it('test_409_while_running (AC-28)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const s = setup(1, async () => { await gate; return {}; });
    const svc = s.svc();
    const first = await svc.start(WS, AGENT);
    expect(await code(svc.start(WS, AGENT))).toMatchObject({ code: 'eval_run_in_progress', statusCode: 409 });
    expect(s.store.runs).toHaveLength(1);
    release();
    await first.done;
  });

  it('test_stale_running_allows_new_run (AC-30)', async () => {
    const s = setup(1);
    await s.store.insertRun({ status: 'running', ranAt: new Date(Date.now() - 17 * 60_000) });
    const r = await s.svc().start(WS, AGENT);
    await r.done;
    expect(s.store.runs).toHaveLength(2);
    expect(s.store.runs[1]!.status).toBe('completed');
  });
});

describe('RunExecutor', () => {
  it('test_start_returns_running_then_completes (AC-19)', async () => {
    const s = setup(2);
    const r = await s.svc().start(WS, AGENT);
    expect(r.status).toBe('running');
    expect(s.store.runs[0]!.status).toBe('running');
    await r.done;
    expect(s.store.runs[0]).toMatchObject({ status: 'completed', statusReason: null, passed: 2, total: 2 });
  });

  it('test_messages_exclude_hidden_expectation (AC-20)', async () => {
    const s = setup(1, undefined, { skills: [{ name: 'sec', body: 'skill body' }] });
    await (await s.svc().start(WS, AGENT)).done;
    const text = JSON.stringify(s.llm.calls[0]!.messages);
    for (const bad of ['SECRETNAME', 'HIDDENNOTES', 'must_find', 'must_not_flag', 'case-001', 'Memory', 'Project context', 'Callers', 'Intent']) {
      expect(text).not.toContain(bad);
    }
    expect(text).toContain('skill body');
    expect(text).toContain('Add thing');
    expect((s.llm.calls[0] as { sessionId?: string }).sessionId).toBe('eval:run-1:0');
  });

  it('test_offhunk_finding_dropped_with_reason (AC-21)', async () => {
    const s = setup(1, async () => ({ findings: [finding('src/a.ts', 1, 2), finding('src/a.ts', 50, 51)] }));
    await (await s.svc().start(WS, AGENT)).done;
    const row = s.store.results[0]!;
    expect((row.findings as unknown[]).length).toBe(1);
    const dropped = row.dropped as { reason: string }[];
    expect(dropped).toHaveLength(1);
    expect(dropped[0]!.reason).toBeTruthy();
    expect(s.store.runs[0]).toMatchObject({ invalidCitations: 1, citationAccuracy: 0.5 });
  });

  it('test_config_snapshot_fields_and_skill_hash (AC-24)', async () => {
    const s = setup(1, undefined, {
      skills: [{ name: 'a', body: 'one' }, { name: 'off', body: 'x', enabled: false }],
    });
    const r = await s.svc().start(WS, AGENT);
    await r.done;
    const detail = await s.svc().getRun(WS, r.run_id);
    expect(detail.agent_config).toMatchObject({
      agent_version: 3, system_prompt: 'be careful', provider: 'openai', model: 'gpt-x', strategy: 'single-pass',
    });
    expect(detail.agent_config.prompt_version).toMatch(/^[0-9a-f]{64}$/);
    expect(detail.agent_config.skills).toHaveLength(1);
    expect(detail.agent_config.skills[0]).toMatchObject({ name: 'a' });
    expect(detail.agent_config.skills[0]!.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(detail.dataset_version).toMatch(/^[0-9a-f]{64}$/);
  });

  it('test_one_call_per_case_sequential (AC-25) + test_finish_log_entry (AC-32)', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const s = setup(3, async () => {
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      return { findings: [finding()] };
    });
    await (await s.svc().start(WS, AGENT, s.log)).done;
    expect(s.llm.calls).toHaveLength(3);
    expect(maxInFlight).toBe(1);
    expect(s.log.entries).toHaveLength(1);
    expect(s.log.entries[0]!.msg).toBe('eval run finished');
    expect(s.log.entries[0]!.obj).toMatchObject({
      agent_calls: 3, scoring_llm_calls: 0, cases_total: 3, cases_executed: 3, cases_errored: 0, cases_skipped: 0,
      tokens_in: 30, tokens_out: 15,
    });
    expect(s.log.entries[0]!.obj).toHaveProperty('cost_usd');
    expect(s.log.entries[0]!.obj).toHaveProperty('duration_ms');
  });

  it('test_case_timeout_error (AC-26)', async () => {
    const s = setup(2, async (call) => {
      if (call === 1) await new Promise((r) => setTimeout(r, 200));
      return { findings: [finding()] };
    });
    await (await s.svc({ ...DEFAULT_LIMITS, caseTimeoutMs: 20 }).start(WS, AGENT)).done;
    expect(s.store.results[0]).toMatchObject({ outcome: 'error', errorReason: 'timeout', passed: false });
    expect(s.store.results[1]).toMatchObject({ outcome: 'pass' });
    expect(s.store.runs[0]!.status).toBe('completed'); // one error ≠ failed (AC-29)
  });

  it('test_time_cap_partial (AC-27)', async () => {
    const s = setup(4, async (call) => {
      if (call === 1) s.clock.t += 16 * 60_000;
      return { findings: [finding()] };
    });
    await (await s.svc().start(WS, AGENT)).done;
    expect(s.llm.calls).toHaveLength(1);
    expect(s.store.results.map((r) => [r.position, r.outcome, r.errorReason])).toEqual([
      [1, 'pass', null], [2, 'skipped', 'time_cap'], [3, 'skipped', 'time_cap'], [4, 'skipped', 'time_cap'],
    ]);
    expect(s.store.runs[0]).toMatchObject({ status: 'partial', statusReason: 'time_cap', total: 4, passed: 1, recall: 0.25 });
  });

  it('test_cost_cap_partial (AC-27)', async () => {
    const s = setup(4, async () => ({ findings: [finding()], cost: 1.1 }));
    await (await s.svc().start(WS, AGENT)).done;
    expect(s.llm.calls).toHaveLength(2);
    expect(s.store.results.filter((r) => r.errorReason === 'cost_cap')).toHaveLength(2);
    expect(s.store.runs[0]).toMatchObject({ status: 'partial', statusReason: 'cost_cap' });
    expect(s.store.runs[0]!.costUsd).toBeCloseTo(2.2);
  });

  it('test_one_error_completed_all_error_failed (AC-29)', async () => {
    const one = setup(2, async (call) => { if (call === 1) throw new Error('secret provider payload sk-123'); return {}; });
    await (await one.svc().start(WS, AGENT)).done;
    expect(one.store.runs[0]!.status).toBe('completed');
    expect(one.store.results[0]).toMatchObject({ outcome: 'error', errorReason: 'model_error' });
    expect(JSON.stringify(one.store.results)).not.toContain('sk-123');

    const all = setup(2, async () => { throw new Error('boom'); });
    await (await all.svc().start(WS, AGENT)).done;
    expect(all.store.runs[0]).toMatchObject({ status: 'failed', statusReason: 'all_errored' });
  });

  it('test_model_error_detail_logged_not_stored', async () => {
    const s = setup(1, async () => { throw new Error('400 tool_use without tool_result'); });
    await (await s.svc().start(WS, AGENT, s.log)).done;
    const detail = s.log.entries.find((e) => e.msg === 'eval case error detail');
    // the server log keeps the provider message for diagnosis; stored rows never do
    expect(detail?.obj).toMatchObject({ case_position: 1, arm: 'agent', message: '400 tool_use without tool_result' });
    expect(JSON.stringify(s.store.results)).not.toContain('tool_use');
  });

  it('test_run_detail_all_fields (AC-31)', async () => {
    const s = setup(2, undefined, {}, [{}, { expectation: 'must_not_flag' }]);
    const r = await s.svc().start(WS, AGENT);
    await r.done;
    const d = await s.svc().getRun(WS, r.run_id);
    expect(d).toMatchObject({ status: 'completed', total: 2, passed: 1, tokens_in: 20, tokens_out: 10 });
    expect(d.metrics).toMatchObject({ recall: 1, precision: 0.5 });
    expect(d.results).toHaveLength(2);
    expect(d.results[0]).toMatchObject({
      case_id: 'case-001', outcome: 'pass', passed: true, missed: false, tokens_in: 10, tokens_out: 5,
      case_snapshot: { name: 'SECRETNAME-1', expectation: 'must_find', file: 'src/a.ts', start_line: 1, end_line: 2 },
    });
    expect(d.results[0]!.findings[0]).toMatchObject({ classification: 'match' });
    expect(d.results[1]).toMatchObject({ outcome: 'fail', passed: false });
    expect(d.results[1]!.findings[0]).toMatchObject({ classification: 'false_positive' });
    expect((await s.svc().recentRuns(WS, 999))).toHaveLength(1);
  });

  it('test_result_row_written_before_next_case (AC-55)', async () => {
    let seen = -1;
    let runState: unknown;
    const s = setup(3, async (call) => {
      if (call === 2) {
        seen = s.store.results.length;
        runState = { status: s.store.runs[0]!.status, recall: s.store.runs[0]!.recall };
      }
      return { findings: [finding()] };
    });
    await (await s.svc().start(WS, AGENT)).done;
    expect(seen).toBe(1);
    expect(runState).toEqual({ status: 'running', recall: null });
  });

  it('test_crash_is_logged_and_run_interrupted (AC-19)', async () => {
    const s = setup(2);
    s.store.failInsertResultOn = 1;
    const r = await s.svc().start(WS, AGENT, s.log);
    await r.done;
    expect(s.store.failedWith).toEqual(['interrupted']);
    const e = s.log.entries.find((x) => x.msg === 'eval run crashed')!;
    expect(e.obj).toMatchObject({ run_id: r.run_id, error: 'Error', message: 'simulated crash' });
  });

  it('test_crash_midrun_keeps_written_results (AC-55)', async () => {
    const s = setup(4);
    s.store.failInsertResultOn = 3;
    const r = await s.svc().start(WS, AGENT);
    await r.done;
    expect(s.store.results).toHaveLength(2);
    expect(s.store.failedWith).toEqual(['interrupted']);
    // stale `running` read presents failed/interrupted and still lists the rows
    s.store.runs[0]!.status = 'running';
    s.store.runs[0]!.ranAt = new Date(Date.now() - 20 * 60_000);
    const d = await s.svc().getRun(WS, r.run_id);
    expect(d).toMatchObject({ status: 'failed', status_reason: 'interrupted' });
    expect(d.results).toHaveLength(2);
    expect(s.store.runs[0]!.status).toBe('running'); // input row untouched by the mapper
  });

  it('test_case_cap_52_cases_partial (AC-56)', async () => {
    const s = setup(52);
    await (await s.svc().start(WS, AGENT, s.log)).done;
    expect(s.llm.calls).toHaveLength(50);
    const skipped = s.store.results.filter((r) => r.outcome === 'skipped');
    expect(skipped.map((r) => [r.position, r.errorReason, r.missed])).toEqual([
      [51, 'case_cap', true], [52, 'case_cap', true],
    ]);
    expect(s.store.runs[0]).toMatchObject({ status: 'partial', statusReason: 'case_cap', total: 52, passed: 50 });
    expect(s.store.runs[0]!.recall).toBeCloseTo(50 / 52);
    expect(s.log.entries[0]!.obj).toMatchObject({ cases_total: 52, cases_skipped: 2, agent_calls: 50 });
  });
});

describe('single-case run (AC-62/AC-63)', () => {
  it('test_single_case_run_scope_and_dataset_version', async () => {
    const s = setup(3);
    const r = await s.svc().start(WS, AGENT, s.log, { case_id: 'case-002' });
    await r.done;
    expect(s.llm.calls).toHaveLength(1);
    expect(s.store.runs[0]).toMatchObject({ scope: 'single_case', total: 1, status: 'completed' });
    expect(s.store.results).toHaveLength(1);
    expect(s.store.runs[0]!.datasetVersion).toBe(datasetVersion([s.store.cases[1]!]));
    expect(s.store.runs[0]!.datasetVersion).not.toBe(datasetVersion(s.store.cases));
  });

  it('test_single_case_draft_422_case_not_confirmed', async () => {
    const s = setup(2, undefined, {}, [{}, { status: 'draft' }]);
    expect(await code(s.svc().start(WS, AGENT, undefined, { case_id: 'case-002' }))).toMatchObject({
      code: 'case_not_confirmed', statusCode: 422,
    });
    expect(s.store.runs).toHaveLength(0);
  });

  it('test_single_case_foreign_case_404', async () => {
    const s = setup(1, undefined, {}, [{}]);
    s.store.cases.push(makeCase(9, { ownerId: 'other-agent' }), makeCase(8, { ownerKind: 'skill', ownerId: 'skill1' }));
    for (const id of ['nope', 'case-009', 'case-008']) {
      expect(await code(s.svc().start(WS, AGENT, undefined, { case_id: id }))).toMatchObject({
        code: 'case_not_found', statusCode: 404,
      });
    }
    expect(s.store.runs).toHaveLength(0);
  });

  it('test_single_case_409_while_running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const s = setup(2, async () => { await gate; return {}; });
    const svc = s.svc();
    const first = await svc.start(WS, AGENT);
    expect(await code(svc.start(WS, AGENT, undefined, { case_id: 'case-001' }))).toMatchObject({
      code: 'eval_run_in_progress', statusCode: 409,
    });
    release();
    await first.done;
  });
});

describe('scoring/run diff sanity', () => {
  it('diffText fixture parses with one file', () => {
    expect(diffText()).toContain('@@ -1,1 +1,5 @@');
  });
});
