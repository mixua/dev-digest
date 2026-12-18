import { describe, expect, it } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import {
  BASELINE_SYSTEM_PROMPT, buildConfigSnapshot, buildSkillConfigSnapshot, datasetVersion, defaultCaseName,
  extractFragment, parseManualDiff, promptHash, rangeInFragment, skillHash,
} from './snapshot.js';

const diff = (files: { path: string; start: number; n: number }[], raw?: string): UnifiedDiff => ({
  raw: raw ?? files.map((f) => `diff --git a/${f.path} b/${f.path}\n--- a/${f.path}\n+++ b/${f.path}\n@@ -1 +${f.start},${f.n} @@\n+x`).join('\n'),
  files: files.map((f) => ({
    path: f.path, additions: f.n, deletions: 0,
    hunks: [{ file: f.path, oldStart: 1, oldLines: 1, newStart: f.start, newLines: f.n,
      newLineNumbers: Array.from({ length: f.n }, (_, i) => f.start + i) }],
  })),
});

describe('datasetVersion (AC-23)', () => {
  const a = { id: 'a', updatedAt: new Date('2026-01-01T00:00:00Z') };
  const b = { id: 'b', updatedAt: new Date('2026-01-02T00:00:00Z') };
  it('order-independent, updated_at-sensitive', () => {
    expect(datasetVersion([a, b])).toBe(datasetVersion([b, a]));
    expect(datasetVersion([a, b])).not.toBe(datasetVersion([a, { ...b, updatedAt: new Date('2026-01-03T00:00:00Z') }]));
    expect(datasetVersion([a, b])).not.toBe(datasetVersion([a]));
  });
});

describe('config snapshot (AC-24)', () => {
  const agent = { version: 3, systemPrompt: 'be nice', provider: 'openai', model: 'gpt-4.1', strategy: 'single' };
  it('hashes prompt and skills; skill body change changes hash at same version', () => {
    const s1 = buildConfigSnapshot(agent, [{ name: 'sec', body: 'v1' }]);
    const s2 = buildConfigSnapshot(agent, [{ name: 'sec', body: 'v2' }]);
    expect(s1.version).toBe(3);
    expect(s1.promptHash).toBe(promptHash('be nice'));
    expect(s1.systemPrompt).toBe('be nice');
    expect(s1.skills[0]).toEqual({ name: 'sec', hash: skillHash('v1') });
    expect(s1.skills[0]?.hash).not.toBe(s2.skills[0]?.hash);
    expect(s1.promptHash).toBe(s2.promptHash);
  });
  it('keeps skill order', () => {
    const s = buildConfigSnapshot(agent, [{ name: 'b', body: '1' }, { name: 'a', body: '2' }]);
    expect(s.skills.map((x) => x.name)).toEqual(['b', 'a']);
  });
});

describe('extractFragment (AC-8)', () => {
  it('returns the file slice only', () => {
    const d = diff([{ path: 'a.ts', start: 10, n: 3 }, { path: 'b.ts', start: 1, n: 1 }]);
    const f = extractFragment(d, 'a.ts');
    expect(f.text).toContain('a/a.ts');
    expect(f.text).not.toContain('b.ts');
  });
  it('diff_unavailable for missing file or no hunks', () => {
    expect(() => extractFragment(diff([{ path: 'a.ts', start: 1, n: 1 }]), 'zz.ts')).toThrow('diff_unavailable');
    const d = diff([{ path: 'a.ts', start: 1, n: 1 }]);
    d.files[0]!.hunks = [];
    expect(() => extractFragment(d, 'a.ts')).toThrow('diff_unavailable');
  });
  it('fragment_too_large over 60,000 chars, never truncated; exactly 60,000 ok', () => {
    const mk = (len: number) => {
      const head = 'diff --git a/a.ts b/a.ts\n';
      return diff([{ path: 'a.ts', start: 1, n: 1 }], head + 'x'.repeat(len - head.length));
    };
    expect(() => extractFragment(mk(60_001), 'a.ts')).toThrow('fragment_too_large');
    expect(extractFragment(mk(60_000), 'a.ts').text).toHaveLength(60_000);
  });
});

describe('rangeInFragment (AC-12)', () => {
  const d = diff([{ path: 'a.ts', start: 10, n: 5 }]); // lines 10-14
  it.each([
    [0, 3, 'invalid_range'],
    [10, 5, 'invalid_range'],
    [1, 9, 'invalid_range'],
    [15, 20, 'invalid_range'],
    [5, 10, 'ok'],
    [14, 30, 'ok'],
    [11, 12, 'ok'],
  ] as const)('%i-%i -> %s', (s, e, want) => {
    expect(rangeInFragment(d, 'a.ts', s, e)).toBe(want);
  });
  it('other file -> invalid_range', () => {
    expect(rangeInFragment(d, 'b.ts', 10, 11)).toBe('invalid_range');
  });
});

describe('defaultCaseName', () => {
  it('category + file + line', () => {
    expect(defaultCaseName('security', 'src/a.ts', 12)).toBe('security: src/a.ts:12');
  });
});

const oneFile = (path: string): UnifiedDiff => diff([{ path, start: 1, n: 2 }]);
const fakeParse = (t: string): UnifiedDiff => {
  if (t === 'two') return { raw: t, files: [...oneFile('a.ts').files, ...oneFile('b.ts').files] };
  if (t === 'del')
    return {
      raw: t,
      files: [{ path: 'a.ts', additions: 0, deletions: 1, hunks: [{ file: 'a.ts', oldStart: 1, oldLines: 1, newStart: 1, newLines: 0, newLineNumbers: [] }] }],
    };
  if (t === 'one') return oneFile('a.ts');
  return { raw: t, files: [] };
};
const reasonOf = (f: () => unknown): unknown => {
  try { f(); } catch (e) { return (e as Error).message; }
  return null;
};

describe('parseManualDiff (AC-66)', () => {
  it('test_parse_manual_diff_rejects_two_files_deletion_only_garbage', () => {
    expect(parseManualDiff('one', fakeParse)).toMatchObject({ file: 'a.ts' });
    for (const bad of ['two', 'del', 'garbage']) expect(reasonOf(() => parseManualDiff(bad, fakeParse))).toBe('invalid_diff');
  });
  it('test_parse_manual_diff_60001_too_large', () => {
    expect(reasonOf(() => parseManualDiff('x'.repeat(60_001), fakeParse))).toBe('fragment_too_large');
    expect(reasonOf(() => parseManualDiff('x'.repeat(60_000), fakeParse))).toBe('invalid_diff');
  });
});

describe('single-case dataset_version (AC-23)', () => {
  it('test_dataset_version_single_case_equals_one_element_set', () => {
    const c = { id: 'c1', updatedAt: new Date('2026-01-01T00:00:00Z') };
    expect(datasetVersion([c])).toBe(datasetVersion([{ ...c }]));
    expect(datasetVersion([c])).not.toBe(datasetVersion([c, { id: 'c2', updatedAt: c.updatedAt }]));
  });
});

describe('buildSkillConfigSnapshot (AC-72)', () => {
  it('test_skill_snapshot_fields', () => {
    const s = buildSkillConfigSnapshot({ name: 'sec', version: 3, body: 'BODY' }, { provider: 'openrouter', model: 'm1' });
    expect(s).toEqual({
      baseline_prompt_hash: promptHash(BASELINE_SYSTEM_PROMPT),
      baseline_prompt: BASELINE_SYSTEM_PROMPT,
      provider: 'openrouter',
      model: 'm1',
      skill: { name: 'sec', version: 3, content_hash: skillHash('BODY'), body: 'BODY' },
    });
  });
});
