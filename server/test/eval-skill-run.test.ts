import { describe, expect, it } from 'vitest';
import { EvalRunService } from '../src/modules/evals/run-service.js';
import { DEFAULT_LIMITS } from '../src/modules/evals/run-executor.js';
import {
  MemStore, ScriptedLLM, SKILL, WS, finding, logSink, makeCase, makeContainer,
  type HarnessOpts, type Script,
} from './helpers/eval-run-harness.js';

const SKILL_BODY = 'SKILLBODY-use-parameterised-queries';

function setup(n: number, script?: Script, opts: HarnessOpts = {}, over: Parameters<typeof makeCase>[1][] = []) {
  const store = new MemStore();
  store.cases = Array.from({ length: n }, (_, i) =>
    makeCase(i + 1, { ownerKind: 'skill', ownerId: SKILL, ...(over[i] ?? {}) }),
  );
  const llm = new ScriptedLLM(script);
  const { container } = makeContainer({ skill: { body: SKILL_BODY }, ...opts, llm });
  const log = logSink();
  return { store, llm, log, svc: () => new EvalRunService(container, store, { now: () => 1_000_000, limits: DEFAULT_LIMITS }) };
}

const code = (p: Promise<unknown>) => p.then(() => null, (e) => (e as { code: string; statusCode: number }));
const text = (c: { messages: unknown }) => JSON.stringify(c.messages);

describe('skill runs (control vs treatment)', () => {
  it('test_skill_run_two_calls_per_case_control_has_no_skill (AC-71)', async () => {
    const s = setup(2);
    await (await s.svc().startSkill(WS, SKILL, s.log)).done;
    expect(s.llm.calls).toHaveLength(4);
    // per case: control first, then treatment
    for (const i of [0, 2]) {
      expect(text(s.llm.calls[i]!)).not.toContain('## Skills');
      expect(text(s.llm.calls[i]!)).not.toContain(SKILL_BODY);
      expect(text(s.llm.calls[i + 1]!)).toContain(SKILL_BODY);
      expect(text(s.llm.calls[i + 1]!).split(SKILL_BODY)).toHaveLength(2); // exactly this skill
    }
    expect(s.store.results.map((r) => [r.position, r.arm])).toEqual([
      [1, 'control'], [1, 'treatment'], [2, 'control'], [2, 'treatment'],
    ]);
  });

  it('test_skill_run_snapshot_fields_and_feature_model (AC-72)', async () => {
    const dflt = setup(1);
    await (await dflt.svc().startSkill(WS, SKILL)).done;
    expect(dflt.store.runs[0]).toMatchObject({ ownerKind: 'skill', skillId: SKILL, scope: 'all', model: 'deepseek/deepseek-v4-flash' });
    expect(dflt.store.runs[0]!.skillConfig).toMatchObject({
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      skill: { name: 'sec-skill', version: 2, body: SKILL_BODY },
    });
    expect((dflt.store.runs[0]!.skillConfig as { baseline_prompt_hash: string }).baseline_prompt_hash).toMatch(/^[0-9a-f]{64}$/);

    const over = setup(1, undefined, { skillEval: { provider: 'openai', model: 'gpt-custom' } });
    await (await over.svc().startSkill(WS, SKILL)).done;
    expect(over.store.runs[0]!.model).toBe('gpt-custom');
    expect(over.llm.calls.every((c) => c.model === 'gpt-custom')).toBe(true);
  });

  it('test_skill_run_arms_metrics_and_delta (AC-73)', async () => {
    // control misses (no finding), treatment finds
    const s = setup(2, async (call) => ({ findings: call % 2 === 0 ? [finding()] : [] }));
    const r = await s.svc().startSkill(WS, SKILL);
    await r.done;
    expect(s.store.runs[0]).toMatchObject({ status: 'completed', recall: 1, passed: 2, total: 2 });
    expect(s.store.runs[0]!.controlMetrics).toMatchObject({ recall: 0 });
    expect(s.store.runs[0]!.deltaMetrics).toMatchObject({ recall: 100, precision: null });
    const d = await s.svc().getRun(WS, r.run_id);
    expect(d.arms).toMatchObject({
      control: { passed: 0, total: 2, metrics: { recall: 0 } },
      treatment: { passed: 2, total: 2, metrics: { recall: 1 } },
      delta: { recall: 100 },
    });
    expect(d.results.map((x) => x.arm)).toEqual(['control', 'treatment', 'control', 'treatment']);
  });

  it('test_skill_run_cost_cap_covers_both_arms (AC-75)', async () => {
    // 0.7/call: case 1 -> 1.4, case 2 control -> 2.1 > cap, so case 2 treatment and cases 3-4 are skipped
    const s = setup(4, async () => ({ findings: [finding()], cost: 0.7 }));
    await (await s.svc().startSkill(WS, SKILL, s.log)).done;
    expect(s.llm.calls).toHaveLength(3);
    const skipped = s.store.results.filter((r) => r.outcome === 'skipped');
    expect(skipped.map((r) => [r.position, r.arm, r.errorReason])).toEqual([
      [2, 'treatment', 'cost_cap'],
      [3, 'control', 'cost_cap'], [3, 'treatment', 'cost_cap'],
      [4, 'control', 'cost_cap'], [4, 'treatment', 'cost_cap'],
    ]);
    expect(s.store.runs[0]).toMatchObject({ status: 'partial', statusReason: 'cost_cap' });
    expect(s.store.runs[0]!.costUsd).toBeCloseTo(2.1);
  });

  it('test_skill_run_log_agent_calls_2x (AC-75)', async () => {
    const s = setup(3);
    await (await s.svc().startSkill(WS, SKILL, s.log)).done;
    expect(s.log.entries).toHaveLength(1);
    expect(s.log.entries[0]!.obj).toMatchObject({ agent_calls: 6, scoring_llm_calls: 0 });
  });

  it('test_skill_run_409_and_no_confirmed_422 (AC-75)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const s = setup(1, async () => { await gate; return {}; });
    const svc = s.svc();
    const first = await svc.startSkill(WS, SKILL);
    expect(await code(svc.startSkill(WS, SKILL))).toMatchObject({ code: 'eval_run_in_progress', statusCode: 409 });
    release();
    await first.done;

    const none = setup(1, undefined, {}, [{ status: 'draft' }]);
    expect(await code(none.svc().startSkill(WS, SKILL))).toMatchObject({ code: 'no_confirmed_cases', statusCode: 422 });
    expect(none.store.runs).toHaveLength(0);

    expect(await code(s.svc().startSkill(WS, 'nope'))).toMatchObject({ code: 'skill_not_found', statusCode: 404 });
  });

  it('skill runs: provider not configured is 422 with no run row', async () => {
    const s = setup(1, undefined, { llmThrows: true });
    expect(await code(s.svc().startSkill(WS, SKILL))).toMatchObject({ code: 'provider_not_configured', statusCode: 422 });
    expect(s.store.runs).toHaveLength(0);
    expect(s.llm.calls).toHaveLength(0);
  });

  it('skill and agent runs do not block each other', async () => {
    const s = setup(1);
    await s.store.insertRun({ status: 'running', ranAt: new Date() }); // agent run in flight
    const r = await s.svc().startSkill(WS, SKILL);
    await r.done;
    expect(s.store.runs[1]!.status).toBe('completed');
  });
});
