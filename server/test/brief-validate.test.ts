import { describe, it, expect } from 'vitest';
import { groundBrief, normalizePath, type BriefModelOutput } from '../src/modules/brief/validate.js';

const risk = (title: string, severity: 'high' | 'medium' | 'low', file_refs: string[]) => ({
  kind: 'k',
  title,
  explanation: 'e',
  severity,
  file_refs,
});
const out = (p: Partial<BriefModelOutput>): BriefModelOutput => ({
  summary: 's',
  risks: [],
  review_focus: [],
  ...p,
});
const allowed = new Set(['src/a.ts', 'src/b.ts']);

describe('groundBrief', () => {
  it('drops invented paths and risks with empty file_refs, keeping only valid refs', () => {
    const r = groundBrief(
      out({
        risks: [
          risk('ok', 'low', ['src/a.ts', 'src/ghost.ts']),
          risk('bad', 'high', ['src/ghost.ts']),
          risk('empty', 'high', []),
        ],
        review_focus: [{ file: 'src/ghost.ts', line: 3, reason: 'x' }],
      }),
      allowed,
    );
    expect(r.risks.map((x) => x.title)).toEqual(['ok']);
    expect(r.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(r.review_focus).toEqual([]);
    expect(r.dropped).toHaveLength(3);
  });

  it('normalizes prefixes and writes normalized paths back', () => {
    expect(normalizePath('./a/src/a.ts')).toBe('src/a.ts');
    const r = groundBrief(
      out({
        risks: [risk('t', 'low', ['b/src/a.ts'])],
        review_focus: [{ file: './src/b.ts', line: 2, reason: 'x' }],
      }),
      allowed,
    );
    expect(r.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(r.review_focus[0]!.file).toBe('src/b.ts');
  });

  it('drops bad lines (0, -3, 1.5)', () => {
    const r = groundBrief(
      out({
        review_focus: [0, -3, 1.5, 4].map((line) => ({ file: 'src/a.ts', line, reason: 'x' })),
      }),
      allowed,
    );
    expect(r.review_focus.map((f) => f.line)).toEqual([4]);
    expect(r.dropped.filter((d) => d.reason === 'bad_line')).toHaveLength(3);
  });

  it('orders risks high->medium->low (stable) and caps focus at 10 in model order', () => {
    const r = groundBrief(
      out({
        risks: [
          risk('l', 'low', ['src/a.ts']),
          risk('m1', 'medium', ['src/a.ts']),
          risk('h', 'high', ['src/a.ts']),
          risk('m2', 'medium', ['src/a.ts']),
        ],
        review_focus: Array.from({ length: 12 }, (_, i) => ({
          file: 'src/a.ts',
          line: i + 1,
          reason: 'x',
        })),
      }),
      allowed,
    );
    expect(r.risks.map((x) => x.title)).toEqual(['h', 'm1', 'm2', 'l']);
    expect(r.review_focus.map((f) => f.line)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(r.dropped).toHaveLength(2);
  });

  it('AC-37: out-of-range line clamps to first range start; no-range files keep line', () => {
    const ranges = new Map([['src/a.ts', [{ start: 114, end: 121 }]]]);
    const r = groundBrief(
      out({
        review_focus: [
          { file: 'src/a.ts', line: 1, reason: 'x' },
          { file: 'src/a.ts', line: 118, reason: 'in' },
          { file: 'src/b.ts', line: 7, reason: 'blast-only' },
        ],
      }),
      allowed,
      ranges,
    );
    expect(r.review_focus.map((f) => f.line)).toEqual([114, 118, 7]);
    expect(r.clamped).toHaveLength(1);
  });
});
