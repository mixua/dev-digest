import { describe, it, expect } from 'vitest';
import { taskLine, findingRowToDto } from '../src/modules/reviews/helpers.js';

/**
 * Unit coverage for the review task-line. The key invariant: our trusted
 * instruction always tells the model to review the whole diff and never
 * withhold a security/correctness finding — no matter what the PR text claims.
 */

describe('taskLine', () => {
  const pull = { number: 3, title: 'test: vulnerable fixture', author: 'burnjohn' } as never;

  it('names the PR being reviewed', () => {
    const line = taskLine(pull);
    expect(line).toContain('#3');
    expect(line).toContain('test: vulnerable fixture');
  });

  it('keeps the non-negotiable "never withhold security" rule', () => {
    const line = taskLine(pull);
    expect(line).toMatch(/never .*withhold .*(or downgrade )?.*security/i);
    expect(line).toMatch(/review the entire diff/i);
  });
});

describe('findingRowToDto', () => {
  const row = {
    id: 'f1', severity: 'high', category: 'bug', title: 't', file: 'a.ts', startLine: 1, endLine: 2,
    rationale: 'r', suggestion: null, confidence: 0.9, kind: 'finding', trifectaComponents: null,
    reviewId: 'r1', acceptedAt: null, dismissedAt: null,
  } as never;

  it('carries eval_case_id (null by default)', () => {
    expect(findingRowToDto(row).eval_case_id).toBeNull();
    expect(findingRowToDto(row, 'c1').eval_case_id).toBe('c1');
  });
});
