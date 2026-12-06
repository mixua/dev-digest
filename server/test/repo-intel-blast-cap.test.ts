import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

// Per-changed-symbol caller cap in tryPersistentBlast.
describe('RepoIntel blast — per-symbol caller cap', () => {
  it('caps each viaSymbol at MAX_CALLERS_PER_SYMBOL and fetches facts for capped files only', async () => {
    const factsCalls: string[][] = [];
    const svc = new RepoIntelService({ config: { repoIntelEnabled: true }, db: {} as never } as never);
    const rows = (via: string, n: number, off: number) =>
      Array.from({ length: n }, (_, i) => ({
        fromPath: `src/${via}${i}.ts`,
        toSymbol: via,
        line: 1,
        rank: off + i + 1,
      }));
    (svc as unknown as { repo: Record<string, unknown> }).repo = {
      tryGetIndexState: async () => ({ status: 'full' }),
      getSymbolRows: async (_r: string, files: string[]) =>
        files.includes('src/changed.ts')
          ? [
              { path: 'src/changed.ts', name: 'a', kind: 'function', startLine: 1, endLine: 5 },
              { path: 'src/changed.ts', name: 'b', kind: 'function', startLine: 6, endLine: 9 },
            ]
          : [],
      getResolvedCallers: async () => [...rows('a', 25, 0), ...rows('b', 3, 100)],
      getFileFacts: async (_r: string, files: string[]) => {
        factsCalls.push(files);
        return [];
      },
    };

    const blast = await svc.getBlastRadius('r1', ['src/changed.ts']);
    const a = blast.callers.filter((c) => c.viaSymbol === 'a');
    const b = blast.callers.filter((c) => c.viaSymbol === 'b');
    expect(blast.degraded).toBe(false);
    expect(a).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(a.map((c) => c.rank).sort((x, y) => y - x)).toEqual(
      Array.from({ length: MAX_CALLERS_PER_SYMBOL }, (_, i) => 25 - i),
    );
    expect(b).toHaveLength(3);
    expect(factsCalls).toHaveLength(1);
    expect(factsCalls[0]).toHaveLength(MAX_CALLERS_PER_SYMBOL + 3);
    expect(factsCalls[0]).not.toContain('src/a0.ts');
  });
});
