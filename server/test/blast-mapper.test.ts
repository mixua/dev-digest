import { describe, it, expect } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { mapBlastResult, resolveDegraded, type BlastContext } from '../src/modules/blast/mapper.js';

type R = Parameters<typeof mapBlastResult>[0];

const ctx: BlastContext = { flagOn: true, indexStatus: 'full' };
const cs = (name: string, file: string) => ({ name, file, kind: 'function' });
const c = (viaSymbol: string, file: string, line: number, rank = 1, symbol = `fn_${file}`) => ({
  viaSymbol,
  file,
  line,
  rank,
  symbol,
});
const res = (p: Partial<R>): R => ({ changedSymbols: [], callers: [], impactedEndpoints: [], ...p });
const run = (r: R, x: BlastContext = ctx) => {
  const out = mapBlastResult(r, x);
  expect(BlastRadius.parse(out)).toEqual(out);
  return out;
};

describe('mapBlastResult', () => {
  it('1: groups 4+2 callers per symbol, sorted rank desc -> file -> line', () => {
    const out = run(
      res({
        changedSymbols: [cs('a', 'src/a.ts'), cs('b', 'src/b.ts')],
        callers: [
          c('a', 'z.ts', 1, 1),
          c('a', 'y.ts', 9, 5),
          c('a', 'y.ts', 2, 5),
          c('a', 'x.ts', 3, 3),
          c('b', 'p.ts', 1, 1),
          c('b', 'q.ts', 1, 2),
        ],
      }),
    );
    expect(out.downstream.map((d) => d.symbol)).toEqual(['a', 'b']);
    expect(out.downstream[0]!.callers.map((x) => `${x.file}:${x.line}`)).toEqual([
      'y.ts:2',
      'y.ts:9',
      'x.ts:3',
      'z.ts:1',
    ]);
    expect(out.downstream[1]!.callers.map((x) => x.file)).toEqual(['q.ts', 'p.ts']);
    expect(out.changed_symbols.map((s) => s.name)).toEqual(['a', 'b']);
  });

  it('2: endpoints/crons are a sorted unique union over caller files', () => {
    const out = run(
      res({
        changedSymbols: [cs('a', 'src/a.ts')],
        callers: [c('a', 'r1.ts', 1), c('a', 'r2.ts', 1), c('a', 'r3.ts', 1)],
        factsByFile: {
          'r1.ts': { endpoints: ['GET /b', 'GET /a'], crons: ['0 * * * *'] },
          'r2.ts': { endpoints: ['GET /a'], crons: ['0 * * * *', '5 * * * *'] },
        },
      }),
    );
    expect(out.downstream[0]!.endpoints_affected).toEqual(['GET /a', 'GET /b']);
    expect(out.downstream[0]!.crons_affected).toEqual(['0 * * * *', '5 * * * *']);
  });

  it('3: drops callers in any decl file of the symbol name', () => {
    const out = run(
      res({
        changedSymbols: [cs('a', 'src/a.ts'), cs('a', 'src/a2.ts')],
        callers: [c('a', 'src/a.ts', 1), c('a', 'src/a2.ts', 2), c('a', 'src/other.ts', 3)],
      }),
    );
    expect(out.downstream).toHaveLength(1);
    expect(out.downstream[0]!.callers.map((x) => x.file)).toEqual(['src/other.ts']);
    expect(out.changed_symbols).toHaveLength(2);
  });

  it('4: symbol without callers gets empty arrays', () => {
    const out = run(res({ changedSymbols: [cs('a', 'src/a.ts')] }));
    expect(out.downstream).toEqual([
      { symbol: 'a', callers: [], endpoints_affected: [], crons_affected: [] },
    ]);
  });

  it('5: empty result + facade no_data + partial index -> index_partial', () => {
    const out = run(res({ degraded: true, reason: 'no_data' }), { flagOn: true, indexStatus: 'partial' });
    expect(out.degraded).toBe(true);
    expect(out.degraded_reason).toBe('index_partial');
    expect(out.downstream).toEqual([]);
  });

  it('6: summary uses unique counts and singular forms', () => {
    const one = run(
      res({
        changedSymbols: [cs('a', 'src/a.ts')],
        callers: [c('a', 'r.ts', 1)],
        factsByFile: { 'r.ts': { endpoints: ['GET /a'], crons: ['* * * * *'] } },
      }),
    );
    expect(one.summary).toBe('1 symbol · 1 caller · 1 endpoint · 1 cron');
    const many = run(
      res({
        changedSymbols: [cs('a', 'src/a.ts'), cs('b', 'src/b.ts')],
        callers: [c('a', 'r1.ts', 1), c('a', 'r2.ts', 1), c('b', 'r1.ts', 2)],
        factsByFile: {
          'r1.ts': { endpoints: ['GET /a'], crons: [] },
          'r2.ts': { endpoints: ['GET /a'], crons: [] },
        },
      }),
    );
    expect(many.summary).toBe('2 symbols · 3 callers · 1 endpoint · 0 crons');
  });

  it('7: degraded precedence', () => {
    const d = (r: Partial<R>, x: Partial<BlastContext>) =>
      resolveDegraded(res(r), { flagOn: true, indexStatus: 'full', ...x });
    expect(d({ degraded: true, reason: 'repo_too_large' }, { flagOn: false })).toEqual({
      degraded: true,
      reason: 'flag_off',
    });
    expect(d({ degraded: true, reason: 'repo_too_large' }, { indexStatus: 'failed' })).toEqual({
      degraded: true,
      reason: 'repo_too_large',
    });
    expect(d({}, { indexStatus: 'failed' })).toEqual({ degraded: true, reason: 'index_failed' });
    expect(d({ degraded: true, reason: 'no_data' }, { indexStatus: 'failed' })).toEqual({
      degraded: true,
      reason: 'index_failed',
    });
    expect(d({}, { indexStatus: 'partial' })).toEqual({ degraded: true, reason: 'index_partial' });
    expect(d({ degraded: true }, { indexReason: 'repo_too_large' })).toEqual({
      degraded: true,
      reason: 'repo_too_large',
    });
    expect(d({ degraded: true, reason: 'no_data' }, {})).toEqual({ degraded: true, reason: 'no_data' });
    expect(d({ degraded: true }, {})).toEqual({ degraded: true, reason: 'no_data' });
    expect(d({}, {})).toEqual({ degraded: false });
    expect('degraded_reason' in run(res({}))).toBe(false);
  });

  it('8: duplicate caller rows are deduped', () => {
    const out = run(
      res({
        changedSymbols: [cs('a', 'src/a.ts')],
        callers: [c('a', 'r.ts', 1, 1, 'f'), c('a', 'r.ts', 1, 9, 'f'), c('a', 'r.ts', 2, 1, 'f')],
      }),
    );
    expect(out.downstream[0]!.callers).toHaveLength(2);
  });
});
