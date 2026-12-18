import { describe, expect, it } from 'vitest';
import type { Finding, LLMProvider, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { EvalCaseService } from '../src/modules/evals/case-service.js';
import { EvalDryRunService } from '../src/modules/evals/dry-run-service.js';
import { BASELINE_SYSTEM_PROMPT } from '../src/modules/evals/snapshot.js';
import { ConfigError } from '../src/platform/errors.js';
import { MockGitClient } from '../src/adapters/mocks.js';

const WS = 'ws-1';
const DIFF =
  'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,3 +1,4 @@\n one\n+two\n three\n+four';
const F = (start = 2, end = 2): Finding =>
  ({
    id: 'f', severity: 'WARNING', category: 'bug', title: 'something', file: 'src/a.ts',
    start_line: start, end_line: end, rationale: 'because', confidence: 0.9,
  }) as Finding;

type Script = (req: StructuredRequest<unknown>) => Promise<Finding[]>;
class FakeLLM implements LLMProvider {
  readonly id = 'openai' as const;
  calls: StructuredRequest<unknown>[] = [];
  constructor(private script: Script = async () => [F()]) {}
  async listModels() { return []; }
  async complete(): Promise<never> { throw new Error('unexpected'); }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push(req as StructuredRequest<unknown>);
    const findings = await this.script(req as StructuredRequest<unknown>);
    const data = { verdict: 'comment', summary: 's', score: 80, findings };
    return {
      data: (req.schema as { parse(x: unknown): T }).parse(data),
      model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.01, raw: JSON.stringify(data), attempts: 1,
    };
  }
}

/** Store that records every call: a dry-run must make none. */
function spyStore() {
  const calls: string[] = [];
  const store = new Proxy({}, { get: (_t, k) => async () => { calls.push(String(k)); return undefined; } });
  return { store: store as never, calls };
}

function setup(opts: { script?: Script; llmThrows?: boolean; timeoutMs?: number; accepted?: boolean } = {}) {
  const llm = new FakeLLM(opts.script);
  const spy = spyStore();
  const pull = { id: 'pr-1', workspaceId: WS, repoId: 'r', number: 7, title: 'PRTITLE', author: 'bob', body: 'PRBODY' };
  const finding = {
    id: 'f-1', file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'warning', category: 'bug', title: 'Bad',
    acceptedAt: opts.accepted === false ? null : new Date(), dismissedAt: null,
  };
  const container = {
    reviewRepo: {
      findingContext: async (id: string) => (id === 'f-1' ? { finding, review: { agentId: 'agent-1' }, pull } : undefined),
      getRepo: async () => ({ owner: 'o', name: 'r', fullName: 'o/r' }),
      getPrFiles: async () => [],
    },
    get git() { return new MockGitClient({ diff: DIFF }); },
    agentsRepo: {
      getById: async (ws: string, id: string) =>
        ws === WS && id === 'agent-1'
          ? { id, name: 'A', systemPrompt: 'AGENTPROMPT', provider: 'openai', model: 'gpt-x', strategy: 'single-pass' }
          : undefined,
      linkedSkills: async () => [{ skill: { name: 'sec', type: 'review', source: 'local', body: 'SKILLBODY', enabled: true } }],
    },
    skillsRepo: {
      getById: async (ws: string, id: string) =>
        ws === WS && id === 'skill-1' ? { id, name: 'sk', type: 'review', source: 'local', body: 'SKILLBODY2', version: 1 } : undefined,
    },
    llm: async () => {
      if (opts.llmThrows) throw new ConfigError('no key');
      return llm;
    },
  };
  const cases = new EvalCaseService(container as never, spy.store);
  const svc = new EvalDryRunService(container as never, cases, opts.timeoutMs ?? 5_000, async () => ({
    provider: 'openrouter', model: 'skill-model',
  }));
  return { svc, llm, spy };
}

const MANUAL = {
  name: 'HIDDENNAME', notes: 'HIDDENNOTES', input_diff: DIFF, expectation: 'must_find' as const, start_line: 2, end_line: 2,
};
const code = (p: Promise<unknown>) =>
  p.then(() => null, (e) => e as { code: string; statusCode: number; message: string });

describe('EvalDryRunService', () => {
  it('test_dry_run_one_call_result_fields (agent + finding)', async () => {
    const s = setup();
    const a = await s.svc.dryRunAgent(WS, 'agent-1', MANUAL);
    expect(a).toMatchObject({ outcome: 'pass', passed: true, expected: 1, got: 1, calls: 1, model: 'gpt-x', tokens_in: 10, tokens_out: 5 });
    expect(a.findings[0]!.classification).toBe('match');
    expect(s.llm.calls).toHaveLength(1);
    const f = await s.svc.dryRunFinding(WS, 'f-1', { start_line: 2, end_line: 3 });
    expect(f).toMatchObject({ passed: true, calls: 1 });
    expect(s.llm.calls).toHaveLength(2);
    const nf = await setup().svc.dryRunAgent(WS, 'agent-1', { ...MANUAL, expectation: 'must_not_flag' });
    expect(nf).toMatchObject({ outcome: 'fail', expected: 0, got: 1 });
  });

  it('test_skill_dry_run_treatment_only_one_call', async () => {
    const s = setup();
    const r = await s.svc.dryRunSkill(WS, 'skill-1', MANUAL);
    expect(r).toMatchObject({ calls: 1, model: 'skill-model' });
    expect(s.llm.calls).toHaveLength(1);
    const json = JSON.stringify(s.llm.calls[0]);
    expect(json).toContain(BASELINE_SYSTEM_PROMPT.slice(0, 40));
    expect(json).toContain('SKILLBODY2');
    expect(json).not.toContain('AGENTPROMPT');
  });

  it('test_dry_run_messages_exclude_hidden_expectation + neutral manual framing', async () => {
    const s = setup();
    await s.svc.dryRunAgent(WS, 'agent-1', MANUAL);
    await s.svc.dryRunFinding(WS, 'f-1');
    for (const c of s.llm.calls) {
      const j = JSON.stringify(c);
      for (const hidden of ['HIDDENNAME', 'HIDDENNOTES', 'must_find', 'must_not_flag']) expect(j).not.toContain(hidden);
    }
    expect(JSON.stringify(s.llm.calls[0])).not.toMatch(/PRTITLE|bob|PRBODY/);
    expect(JSON.stringify(s.llm.calls[1])).toContain('PRBODY');
  });

  it('test_dry_run_persists_nothing', async () => {
    const s = setup();
    await s.svc.dryRunAgent(WS, 'agent-1', MANUAL);
    await s.svc.dryRunSkill(WS, 'skill-1', MANUAL);
    await s.svc.dryRunFinding(WS, 'f-1');
    expect(s.spy.calls).toEqual([]);
  });

  it('test_dry_run_validation_codes_zero_calls', async () => {
    const s = setup();
    const bad = (over: object) => ({ ...MANUAL, ...over });
    const cases: [Promise<unknown>, string][] = [
      [s.svc.dryRunAgent(WS, 'agent-1', bad({ input_diff: 'garbage' })), 'invalid_diff'],
      [s.svc.dryRunAgent(WS, 'agent-1', bad({ start_line: 50, end_line: 60 })), 'invalid_range'],
      [s.svc.dryRunAgent(WS, 'agent-1', bad({ input_diff: DIFF + 'x'.repeat(60_001) })), 'fragment_too_large'],
      [s.svc.dryRunAgent(WS, 'nope', MANUAL), 'agent_not_found'],
      [s.svc.dryRunSkill(WS, 'nope', MANUAL), 'skill_not_found'],
      [s.svc.dryRunSkill(WS, 'skill-1', bad({ input_diff: 'garbage' })), 'invalid_diff'],
      [s.svc.dryRunFinding(WS, 'nope'), 'finding_not_found'],
      [s.svc.dryRunFinding(WS, 'f-1', { start_line: 90, end_line: 91 }), 'invalid_range'],
      [setup({ accepted: false }).svc.dryRunFinding(WS, 'f-1'), 'finding_undecided'],
      [setup({ llmThrows: true }).svc.dryRunAgent(WS, 'agent-1', MANUAL), 'provider_not_configured'],
      [setup({ llmThrows: true }).svc.dryRunSkill(WS, 'skill-1', MANUAL), 'provider_not_configured'],
    ];
    for (const [p, c] of cases) expect(await code(p)).toMatchObject({ code: c });
    expect(s.llm.calls).toHaveLength(0);
  });

  it('test_dry_run_502_llm_failed', async () => {
    const s = setup({ script: async () => { throw new Error('secret-key sk-123 provider payload'); } });
    const e = await code(s.svc.dryRunAgent(WS, 'agent-1', MANUAL));
    expect(e).toMatchObject({ code: 'llm_failed', statusCode: 502 });
    expect(e!.message).not.toContain('sk-123');
  });

  it('test_dry_run_504_eval_timeout', async () => {
    const s = setup({ script: () => new Promise(() => {}), timeoutMs: 20 });
    expect(await code(s.svc.dryRunAgent(WS, 'agent-1', MANUAL))).toMatchObject({ code: 'eval_timeout', statusCode: 504 });
  });
});
