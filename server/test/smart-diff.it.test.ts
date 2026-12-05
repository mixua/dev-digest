import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { SmartDiff } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('GET /pulls/:id/smart-diff (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('200 with and without reviews, 404 on unknown id, no LLM calls', async () => {
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    const llm = new MockLLMProvider('openai', { structured: {} });
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }), llm: { openai: llm } },
    });
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'sd', fullName: 'acme/sd' })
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
    const url = `/pulls/${pr!.id}/smart-diff`;

    const r1 = await app.inject({ method: 'GET', url });
    expect(r1.statusCode).toBe(200);
    expect(SmartDiff.parse(r1.json()).groups.map((g) => g.role)).toEqual(['core', 'docs']);

    const [review] = await db
      .insert(t.reviews)
      .values({
        workspaceId: ws!.id, prId: pr!.id, kind: 'review', verdict: 'comment', summary: 's', score: 90,
      } as typeof t.reviews.$inferInsert)
      .returning();
    await db.insert(t.findings).values({
      reviewId: review!.id, file: 'src/a.ts', startLine: 2, endLine: 2, severity: 'WARNING', category: 'bug',
      title: 'x', rationale: 'y', confidence: 0.5,
    } as typeof t.findings.$inferInsert);
    const r2 = SmartDiff.parse((await app.inject({ method: 'GET', url })).json());
    expect(r2.groups[0]!.files[0]).toMatchObject({ path: 'src/a.ts', finding_lines: [2] });
    expect(r2.groups[0]!.files[0]!.finding_ids).toHaveLength(1);

    const r3 = await app.inject({ method: 'GET', url: '/pulls/00000000-0000-4000-8000-000000000000/smart-diff' });
    expect(r3.statusCode).toBe(404);
    expect(llm.calls.length).toBe(before);
    await app.close();
  });
});
