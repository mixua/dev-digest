import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('eval migrations (Testcontainers pg)', () => {
  let pg: PgFixture;
  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('applies: new table/columns exist; eval endpoints answer', async () => {
    const db = pg.handle.db;
    const cols = async (table: string) =>
      (
        await db.execute(
          sql`select column_name from information_schema.columns where table_name = ${table}`,
        )
      ).map((r) => (r as { column_name: string }).column_name);
    expect(await cols('eval_run_results')).toEqual(expect.arrayContaining(['run_id', 'case_snapshot', 'outcome']));
    expect(await cols('eval_cases')).toEqual(
      expect.arrayContaining(['expectation', 'status', 'source_finding_id', 'start_line']),
    );
    expect(await cols('eval_runs')).toEqual(expect.arrayContaining(['scope', 'skill_id', 'owner_kind', 'arm_stats']));
    expect(await cols('eval_run_results')).toContain('arm');
    expect(await cols('eval_cases')).toContain('origin');

    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: '' }) },
    });
    const [agent] = await db.select().from(t.agents);
    const ok = await app.inject({ method: 'GET', url: `/agents/${agent!.id}/eval-cases` });
    expect(ok.statusCode).toBe(200);
    const miss = await app.inject({ method: 'GET', url: '/eval-runs/00000000-0000-4000-8000-000000000000' });
    expect(miss.statusCode).toBe(404);
    expect(miss.json().error.code).toBe('run_not_found');
    await app.close();
  });
});
