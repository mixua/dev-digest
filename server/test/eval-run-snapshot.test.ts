import { describe, expect, it } from 'vitest';
import { EvalRunService } from '../src/modules/evals/run-service.js';
import { AGENT, MemStore, ScriptedLLM, WS, diffText, finding, makeCase, makeContainer } from './helpers/eval-run-harness.js';

describe('run snapshot isolation (AC-23/AC-24)', () => {
  it('a case edited/deleted after start does not affect the running run', async () => {
    const store = new MemStore();
    store.cases = [makeCase(1), makeCase(2)];
    const original = store.cases[1]!;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const llm = new ScriptedLLM(async (call) => {
      if (call === 1) await gate;
      return { findings: [finding()] };
    });
    const { container } = makeContainer({ llm });
    const svc = new EvalRunService(container, store);
    const run = await svc.start(WS, AGENT);
    const versionAtStart = store.runs[0]!.datasetVersion;

    // edit case 2 in place and drop case 1's row from the store while the run is mid-flight
    original.inputDiff = diffText('src/other.ts', 3);
    original.name = 'RENAMED';
    original.expectation = 'must_not_flag';
    original.updatedAt = new Date();
    store.cases = [original];
    release();
    await run.done;

    const r = store.results.sort((a, b) => a.position - b.position);
    expect(r).toHaveLength(2);
    expect(r[1]!.caseSnapshot).toMatchObject({ name: 'SECRETNAME-2', expectation: 'must_find', file: 'src/a.ts' });
    expect(r[1]!.outcome).toBe('pass');
    expect(JSON.stringify(llm.calls[1]!.messages)).toContain('src/a.ts');
    expect(JSON.stringify(llm.calls[1]!.messages)).not.toContain('src/other.ts');
    expect(store.runs[0]!.datasetVersion).toBe(versionAtStart);
    expect(store.runs[0]!.status).toBe('completed');
  });
});
