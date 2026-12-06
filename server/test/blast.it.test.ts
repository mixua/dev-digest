import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { BlastRadius } from '@devdigest/shared';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('GET /pulls/:id/blast (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('full index, partial index, unknown id; one facade call; no LLM calls', async () => {
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    const llm = new MockLLMProvider('openai', { structured: {} });
    const blastCalls: { repoId: string; files: string[] }[] = [];
    let status: 'full' | 'partial' = 'full';
    const repoIntel = {
      getBlastRadius: async (repoId: string, files: string[]) => {
        blastCalls.push({ repoId, files });
        return {
          changedSymbols: [{ file: 'src/a.ts', name: 'foo', kind: 'function' }],
          callers: [
            { file: 'src/api.ts', symbol: 'handler', viaSymbol: 'foo', line: 7, rank: 2 },
            { file: 'src/cron.ts', symbol: 'job', viaSymbol: 'foo', line: 3, rank: 1 },
          ],
          impactedEndpoints: ['GET /x'],
          factsByFile: {
            'src/api.ts': { endpoints: ['GET /x'], crons: [] },
            'src/cron.ts': { endpoints: [], crons: ['0 * * * *'] },
          },
        };
      },
      getIndexState: async (repoId: string) => ({
        repoId, status, filesIndexed: 2, filesSkipped: 0, durationMs: 1,
        lastIndexedSha: 'x', indexerVersion: 1, updatedAt: new Date(),
      }),
    } as unknown as RepoIntel;
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', REPO_INTEL_ENABLED: 'true' } as NodeJS.ProcessEnv),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), llm: { openai: llm }, repoIntel },
    });
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'bl', fullName: 'acme/bl' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id, repoId: repo!.id, number: 1, title: 't', author: 'a', branch: 'b',
        base: 'main', headSha: 'x', additions: 3, deletions: 0, filesCount: 2, status: 'needs_review', body: '',
      })
      .returning();
    await db.insert(t.prFiles).values([
      { prId: pr!.id, path: 'src/a.ts', additions: 2, deletions: 0, patch: '' },
      { prId: pr!.id, path: 'README.md', additions: 1, deletions: 0, patch: '' },
    ]);
    const before = llm.calls.length;
    const url = `/pulls/${pr!.id}/blast`;

    const r1 = await app.inject({ method: 'GET', url });
    expect(r1.statusCode).toBe(200);
    const b1 = BlastRadius.parse(r1.json());
    expect(b1.degraded).toBe(false);
    expect(b1.summary).toBe('1 symbol · 2 callers · 1 endpoint · 1 cron');
    expect(blastCalls).toHaveLength(1);
    expect(blastCalls[0]!.repoId).toBe(repo!.id);
    expect([...blastCalls[0]!.files].sort()).toEqual(['README.md', 'src/a.ts']);

    status = 'partial';
    const b2 = BlastRadius.parse((await app.inject({ method: 'GET', url })).json());
    expect(b2.degraded).toBe(true);
    expect(b2.degraded_reason).toBe('index_partial');

    const r3 = await app.inject({ method: 'GET', url: '/pulls/00000000-0000-4000-8000-000000000000/blast' });
    expect(r3.statusCode).toBe(404);
    expect(r3.body).toContain('gh pr list');
    expect(llm.calls.length).toBe(before);
    await app.close();
  });
});
