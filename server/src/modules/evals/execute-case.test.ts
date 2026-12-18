import { describe, expect, it } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../../adapters/mocks.js';
import { executeCase } from './execute-case.js';

const diff: UnifiedDiff = {
  raw: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n+x',
  files: [{ path: 'a.ts', additions: 2, deletions: 0, hunks: [{ file: 'a.ts', oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, newLineNumbers: [1, 2] }] }],
};
const base = { systemPrompt: 'sys', model: 'm', strategy: 'single-pass' as const, diff, task: 'task', sessionId: 's' };

describe('executeCase (AC-57)', () => {
  it('test_execute_case_one_call', async () => {
    const llm = new MockLLMProvider('openai', { structured: { verdict: 'approve', summary: 's', score: 95, findings: [] } });
    const r = await executeCase(base, llm, 1000);
    expect(r).toMatchObject({ status: 'executed', reason: null, kept: [], dropped: [] });
    expect(llm.calls.filter((c) => c.method !== 'listModels')).toHaveLength(1);
    expect(r.durationMs).toBeGreaterThanOrEqual(0);
  });
  it('test_execute_case_timeout_reason', async () => {
    const llm = new MockLLMProvider();
    llm.completeStructured = (() => new Promise(() => undefined)) as never;
    expect(await executeCase(base, llm, 10)).toMatchObject({ status: 'error', reason: 'timeout' });
  });
  it('test_execute_case_model_error_reason', async () => {
    const llm = new MockLLMProvider();
    llm.completeStructured = (() => Promise.reject(new Error('secret key sk-123'))) as never;
    const r = await executeCase(base, llm, 1000);
    expect(r).toMatchObject({ status: 'error', reason: 'model_error' });
    expect(JSON.stringify(r)).not.toContain('sk-123');
  });
});
