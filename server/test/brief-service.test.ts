import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { ConfigError } from '../src/platform/errors.js';
import { BriefService } from '../src/modules/brief/service.js';
import type { BriefStore, StoredBrief } from '../src/modules/brief/repository.js';
import type { Container } from '../src/platform/container.js';

vi.mock('../src/modules/settings/feature-models.js', () => ({
  resolveFeatureModel: vi.fn(async () => ({ provider: 'openai', model: 'risk-model' })),
}));

let blastMock: unknown = null;
vi.mock('../src/modules/blast/service.js', () => ({
  BlastService: class {
    async getPrBlastRadius() {
      if (!blastMock) throw new Error('no index');
      return blastMock;
    }
  },
}));

const WS = 'ws1';
const PR = 'pr1';
const fixture = {
  summary: 'does a thing',
  risks: [
    { kind: 'k', title: 'low one', explanation: 'e', severity: 'low', file_refs: ['src/a.ts'] },
    { kind: 'k', title: 'invented', explanation: 'e', severity: 'high', file_refs: ['nope.ts'] },
    { kind: 'k', title: 'high one', explanation: 'e', severity: 'high', file_refs: ['./src/a.ts'] },
  ],
  review_focus: [
    { file: 'src/a.ts', line: 3, reason: 'r' },
    { file: 'src/a.ts', line: 0, reason: 'bad line' },
    { file: 'ghost.ts', line: 1, reason: 'unknown' },
  ],
};

function setup(opts: { focus?: unknown[]; patch?: string; headSha?: string; llm?: () => Promise<unknown>; intent?: unknown; seed?: StoredBrief; agents?: unknown[]; skillsByAgent?: Record<string, unknown[]>; cloneDir?: string } = {}) {
  const mock = new MockLLMProvider('openai', {
    structured: opts.focus ? { ...fixture, risks: [], review_focus: opts.focus } : fixture,
  });
  const rows = new Map<string, StoredBrief>();
  if (opts.seed) rows.set(PR, opts.seed);
  const store: BriefStore = {
    get: async (id) => rows.get(id),
    upsert: async (id, v) => void rows.set(id, v),
  };
  const getIntent = vi.fn(async () => opts.intent as never);
  const pull = { id: PR, repoId: 'r1', title: 't', body: '', headSha: opts.headSha ?? 'sha1' };
  const container = {
    config: { repoIntelEnabled: true },
    reviewRepo: {
      getPull: async (ws: string, id: string) => (ws === WS && id === PR ? pull : undefined),
      getIntent,
      getPrFiles: async () => [{ path: 'src/a.ts', additions: 2, deletions: 1, patch: opts.patch ?? null }],
      getRepo: async () => ({ owner: 'o', name: 'n' }),
    },
    repoIntel: {
      getBlastRadius: async () => {
        throw new Error('no index');
      },
      getIndexState: async () => ({ status: 'full' }),
    },
    agentsRepo: {
      listEnabled: async () => opts.agents ?? [],
      linkedSkills: async (id: string) => opts.skillsByAgent?.[id] ?? [],
    },
    git: Object.assign(new MockGitClient(), { clonePathFor: () => opts.cloneDir ?? '/nonexistent-clone' }),
    llm: opts.llm ?? (async () => mock),
    github: async () => {
      throw new ConfigError('no token');
    },
  } as unknown as Container;
  const info = vi.fn();
  return { svc: new BriefService(container, { info }, store), mock, rows, info, getIntent };
}

const json = (m: Map<string, StoredBrief>) => JSON.stringify([...m]);

describe('BriefService', () => {
  it('one LLM call, grounded output stored, uses risk_brief model, logs payload', async () => {
    const { svc, mock, rows, info, getIntent } = setup();
    const res = await svc.generate(WS, PR);
    expect(mock.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    const req = mock.calls[0]!.req as { model: string; maxRetries: number; timeoutMs: number };
    expect(req).toMatchObject({ model: 'risk-model', maxRetries: 0, timeoutMs: 60_000 });
    expect(getIntent).toHaveBeenCalledTimes(1); // storage read only
    if (res.status !== 'ready') throw new Error('expected ready');
    expect(res.brief.risks.risks.map((r) => r.title)).toEqual(['high one', 'low one']);
    expect(res.brief.risks.risks[0]!.file_refs).toEqual(['src/a.ts']);
    expect(res.brief.review_focus).toEqual([{ file: 'src/a.ts', line: 3, reason: 'r' }]);
    expect(res.brief.intent).toBeNull();
    expect(res.brief.missing).toContain('intent');
    expect(res.meta).toMatchObject({ head_sha: 'sha1', tokens_in: 100, tokens_out: 50, cost_usd: 0.001, stale: false });
    expect(rows.get(PR)!.meta).not.toHaveProperty('stale');

    expect(info).toHaveBeenCalledTimes(1);
    const [obj, msg] = info.mock.calls[0]!;
    expect(msg).toBe('brief: generated (1 LLM call)');
    expect(obj).toMatchObject({
      prId: PR,
      llmCalls: 1,
      tokensIn: 100,
      tokensOut: 50,
      truncated: false,
      dropped: [
        { kind: 'risk', reason: 'no_valid_file_ref' },
        { kind: 'review_focus', reason: 'bad_line' },
        { kind: 'review_focus', reason: 'unknown_file' },
      ],
    });
    expect(typeof obj.estTokens).toBe('number');
  });

  it('cache hit makes no LLM call; stale when head sha moved, without regenerating', async () => {
    const a = setup();
    await a.svc.generate(WS, PR);
    const stored = a.rows.get(PR)!;
    const calls = a.mock.calls.length;
    const hit = await a.svc.get(WS, PR);
    expect(hit).toMatchObject({ status: 'ready', meta: { stale: false } });

    const b = setup({ headSha: 'sha2', seed: stored });
    const stale = await b.svc.get(WS, PR);
    expect(stale).toMatchObject({ status: 'ready', meta: { stale: true } });
    expect(a.mock.calls.length).toBe(calls);
    expect(b.mock.calls).toHaveLength(0);
    expect(await setup().svc.get(WS, PR)).toEqual({ status: 'none' });
  });

  it('llm_failed (502) leaves the cache byte-identical, incl. malformed output', async () => {
    const seeded = setup();
    await seeded.svc.generate(WS, PR);
    const seed = seeded.rows.get(PR)!;
    const bad = new MockLLMProvider('openai', { structured: { nope: 1 } });
    for (const llm of [async () => bad, async () => ({ completeStructured: async () => { throw new Error('sk-secret boom'); } })]) {
      const { svc, rows } = setup({ seed, llm });
      const before = json(rows);
      const err = await svc.generate(WS, PR).catch((e) => e);
      expect(err).toMatchObject({ code: 'llm_failed', statusCode: 502 });
      expect(String(err.message)).not.toContain('sk-secret');
      expect(json(rows)).toBe(before);
    }
  });

  it('model_not_configured (422) when the provider key is missing', async () => {
    const { svc, rows } = setup({ llm: async () => { throw new ConfigError('OPENAI_API_KEY is not configured'); } });
    const err = await svc.generate(WS, PR).catch((e) => e);
    expect(err).toMatchObject({ code: 'model_not_configured', statusCode: 422 });
    expect(rows.size).toBe(0);
  });

  it('pr_not_found (404) for unknown / foreign PR on get and generate', async () => {
    const { svc, mock } = setup();
    for (const [ws, id] of [[WS, 'other'], ['ws-foreign', PR]] as const) {
      expect(await svc.get(ws, id).catch((e) => e)).toMatchObject({ code: 'pr_not_found', statusCode: 404 });
      expect(await svc.generate(ws, id).catch((e) => e)).toMatchObject({ code: 'pr_not_found', statusCode: 404 });
    }
    expect(mock.calls).toHaveLength(0);
  });

  it('AC-16: risks/focus pointing at a blast-only caller file are kept', async () => {
    blastMock = {
      changed_symbols: [],
      downstream: [{ symbol: 's', callers: [{ name: 'c', file: 'src/caller.ts', line: 9 }], endpoints_affected: [], crons_affected: [] }],
      summary: 'sum',
    };
    try {
      const { svc } = setup({ focus: [{ file: 'src/caller.ts', line: 9, reason: 'caller' }] });
      const res = await svc.generate(WS, PR);
      if (res.status !== 'ready') throw new Error('expected ready');
      expect(res.brief.review_focus).toEqual([{ file: 'src/caller.ts', line: 9, reason: 'caller' }]);
    } finally {
      blastMock = null;
    }
  });

  it('AC-11: no stored intent -> missing intent, one LLM call, no intent computation', async () => {
    const { svc, mock, getIntent } = setup({ intent: null });
    const res = await svc.generate(WS, PR);
    if (res.status !== 'ready') throw new Error('expected ready');
    expect(res.brief.missing).toContain('intent');
    expect(mock.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(mock.calls).toHaveLength(1);
    expect(getIntent).toHaveBeenCalledTimes(1);
  });

  it('AC-36/37: ranges reach the prompt without hunks; out-of-range line is clamped and logged', async () => {
    const patch = '@@ -114,7 +114,8 @@ fn\n+added line body\n context body';
    const { svc, mock, info } = setup({ patch, focus: [{ file: 'src/a.ts', line: 1, reason: 'r' }] });
    const res = await svc.generate(WS, PR);
    if (res.status !== 'ready') throw new Error('expected ready');
    expect(res.brief.review_focus).toEqual([{ file: 'src/a.ts', line: 114, reason: 'r' }]);
    const prompt = JSON.stringify(mock.calls[0]!.req);
    expect(prompt).toContain('114–121');
    expect(prompt).not.toContain('@@');
    expect(prompt).not.toContain('added line body');
    expect(info.mock.calls[0]![0].clamped).toEqual([{ kind: 'review_focus', reason: 'line_clamped' }]);
  });

  it('test_specs_dedup_enabled_only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brief-specs-'));
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs/a.md'), 'DOC-A');
    writeFileSync(join(dir, 'docs/b.md'), 'DOC-B');
    writeFileSync(join(dir, 'docs/off.md'), 'DOC-OFF');
    const { svc, mock, info } = setup({
      cloneDir: dir,
      agents: [
        { id: 'a1', contextDocPaths: ['docs/a.md'] },
        { id: 'a2', contextDocPaths: ['docs/a.md'] },
      ],
      skillsByAgent: {
        a1: [
          { skill: { enabled: true, contextDocPaths: ['docs/a.md', 'docs/b.md'] } },
          { skill: { enabled: false, contextDocPaths: ['docs/off.md'] } },
        ],
      },
    });
    await svc.generate(WS, PR);
    expect(info.mock.calls[0]![0].specs_read).toEqual(['docs/a.md', 'docs/b.md']);
    const prompt = JSON.stringify(mock.calls[0]!.req);
    expect(prompt).toContain('DOC-A');
    expect(prompt).not.toContain('DOC-OFF');
    expect(prompt.split('DOC-A')).toHaveLength(2); // read once
  });

  it('test_specs_read_missing_logged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'brief-specs-'));
    writeFileSync(join(dir, 'good.md'), 'GOOD');
    const { svc, mock, info } = setup({
      cloneDir: dir,
      agents: [{ id: 'a1', contextDocPaths: ['good.md', '../etc/passwd'] }],
    });
    const res = await svc.generate(WS, PR);
    if (res.status !== 'ready') throw new Error('expected ready');
    expect(info.mock.calls[0]![0]).toMatchObject({ specs_read: ['good.md'], specs_missing: ['../etc/passwd'] });
    expect(res.brief.missing).not.toContain('project_specs');
    expect(mock.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(mock.calls).toHaveLength(1);
  });
});
