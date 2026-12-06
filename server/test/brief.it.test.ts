import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { BriefResponse } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const fixture = {
  summary: 'adds a',
  risks: [{ kind: 'k', title: 'r', explanation: 'e', severity: 'high', file_refs: ['src/a.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 2, reason: 'why' }],
};

d('GET/POST /pulls/:id/brief (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('none -> ready (all meta fields), regenerate replaces generated_at, 404 foreign, 502 keeps cache', async () => {
    const db = pg.handle.db;
    const [ws] = await db.select().from(t.workspaces);
    let llm = new MockLLMProvider('openai', { structured: fixture });
    const failing = {
      id: 'openai',
      completeStructured: async () => {
        throw new Error('boom');
      },
    } as unknown as MockLLMProvider;
    let current: MockLLMProvider = llm;
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: '' }),
        llm: {
          get openai() {
            return current;
          },
        } as never,
      },
    });
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'br', fullName: 'acme/br' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id, repoId: repo!.id, number: 1, title: 't', author: 'a', branch: 'b',
        base: 'main', headSha: 'sha1', additions: 2, deletions: 0, filesCount: 1, status: 'needs_review', body: '',
      })
      .returning();
    await db.insert(t.prFiles).values([{ prId: pr!.id, path: 'src/a.ts', additions: 2, deletions: 0, patch: '' }]);
    const url = `/pulls/${pr!.id}/brief`;

    const none = await app.inject({ method: 'GET', url });
    expect(none.statusCode).toBe(200);
    expect(none.json()).toEqual({ status: 'none' });
    expect(llm.calls).toHaveLength(0);

    const post = await app.inject({ method: 'POST', url });
    expect(post.statusCode).toBe(200);
    const first = BriefResponse.parse(post.json());
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);

    const got = BriefResponse.parse((await app.inject({ method: 'GET', url })).json());
    if (got.status !== 'ready' || first.status !== 'ready') throw new Error('expected ready');
    expect(Object.keys(got.meta).sort()).toEqual(
      ['cost_usd', 'generated_at', 'head_sha', 'model', 'stale', 'tokens_in', 'tokens_out'],
    );
    expect(got.meta.stale).toBe(false);
    expect(got.brief.review_focus).toHaveLength(1);

    await new Promise((r) => setTimeout(r, 10));
    const again = BriefResponse.parse((await app.inject({ method: 'POST', url })).json());
    if (again.status !== 'ready') throw new Error('expected ready');
    expect(again.meta.generated_at).not.toBe(first.meta.generated_at);

    // stale after head moves, without regeneration
    await db.update(t.pullRequests).set({ headSha: 'sha2' }).where(eq(t.pullRequests.id, pr!.id));
    const stale = BriefResponse.parse((await app.inject({ method: 'GET', url })).json());
    expect(stale.status === 'ready' && stale.meta.stale).toBe(true);

    // 502 leaves cache untouched
    const before = (await db.select().from(t.prBrief).where(eq(t.prBrief.prId, pr!.id)))[0]!.json;
    current = failing;
    const bad = await app.inject({ method: 'POST', url });
    expect(bad.statusCode).toBe(502);
    expect(bad.json().error.code).toBe('llm_failed');
    const after = (await db.select().from(t.prBrief).where(eq(t.prBrief.prId, pr!.id)))[0]!.json;
    expect(after).toEqual(before);

    // unknown PR -> 404 pr_not_found
    const nf = await app.inject({ method: 'GET', url: '/pulls/00000000-0000-4000-8000-000000000000/brief' });
    expect(nf.statusCode).toBe(404);
    expect(nf.json().error.code).toBe('pr_not_found');
    const nfp = await app.inject({ method: 'POST', url: '/pulls/00000000-0000-4000-8000-000000000000/brief' });
    expect(nfp.statusCode).toBe(404);

    // 422 when provider key missing (container.llm throws ConfigError)
    const app2 = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', OPENAI_API_KEY: '' } as NodeJS.ProcessEnv),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }) },
    });
    const nc = await app2.inject({ method: 'POST', url });
    expect(nc.statusCode).toBe(422);
    expect(nc.json().error.code).toBe('model_not_configured');
    llm = current as never;
  });
});
