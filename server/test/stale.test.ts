import { describe, it, expect } from 'vitest';
import { countStale } from '../src/modules/pulls/index.js';

describe('countStale', () => {
  it('counts PRs older than two weeks', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    expect(countStale([{ updatedAt: '2026-11-01T00:00:00Z' }, { updatedAt: '2026-11-30T00:00:00Z' }], now)).toBe(1);
  });
});
