import { describe, it, expect } from 'vitest';
import { toSkillDto } from '../src/modules/skills/helpers.js';

describe('toSkillDto agent_count', () => {
  const row = { id: 'i', name: 'n', description: '', type: 'custom', source: 'manual', body: 'b', enabled: true, version: 1, evidenceFiles: null } as never;
  it('includes agent_count only when given', () => {
    expect(toSkillDto(row, 3).agent_count).toBe(3);
    expect('agent_count' in toSkillDto(row)).toBe(false);
  });
});
