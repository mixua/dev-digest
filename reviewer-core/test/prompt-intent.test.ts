import { describe, it, expect } from 'vitest';
import { assemblePrompt } from '../src/prompt.js';

const userOf = (intent?: string) =>
  assemblePrompt({ system: 'SYS', diff: 'DIFF', callers: 'CALLERS', intent }).messages[1]!.content;

describe('assemblePrompt — intent section', () => {
  it('renders wrapped intent between Callers and Diff', () => {
    const u = userOf('PR fixes login');
    expect(u).toMatch(/## Intent\n<untrusted[^>]*>[\s\S]*PR fixes login[\s\S]*<\/untrusted>/);
    expect(u.indexOf('## Callers')).toBeLessThan(u.indexOf('## Intent'));
    expect(u.indexOf('## Intent')).toBeLessThan(u.indexOf('## Diff to review'));
  });

  it('omits the section when empty or undefined', () => {
    expect(userOf(undefined)).not.toContain('## Intent');
    expect(userOf('')).not.toContain('## Intent');
    expect(userOf('   ')).not.toContain('## Intent');
  });
});
