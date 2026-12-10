import { describe, expect, it } from 'vitest';
import { taskLine } from '../_shared/review-prompt.js';
import type { PullRow } from '../../db/rows.js';
import { buildCaseInput } from './case-input.js';

describe('buildCaseInput', () => {
  it('test_manual_no_meta_neutral_task_no_description (AC-69)', () => {
    for (const meta of [null, {}, { title: null, description: null }]) {
      const r = buildCaseInput({ inputMeta: meta });
      expect(r.prDescription).toBeUndefined();
      expect(r.task).not.toMatch(/#\d|pull request|\bby\b|""/i);
      expect(r.task).toMatch(/ENTIRE diff/);
    }
  });
  it('test_manual_title_only_no_number_author', () => {
    const r = buildCaseInput({ inputMeta: { title: 'Fix login' } });
    expect(r.task).toContain('Fix login');
    expect(r.task).not.toMatch(/#\d/);
    expect(r.task).not.toMatch(/\bby\b/);
    expect(r.prDescription).toBeUndefined();
    expect(buildCaseInput({ inputMeta: { title: 'T', description: 'D' } }).prDescription).toBe('D');
  });
  it('test_pr_meta_uses_task_line', () => {
    const meta = { repo_full_name: 'o/r', pr_number: 7, title: 'T', author: 'al', description: 'desc' };
    const r = buildCaseInput({ inputMeta: meta });
    expect(r.task).toBe(taskLine({ number: 7, title: 'T', author: 'al' } as PullRow));
    expect(r.prDescription).toBe('desc');
  });
});
