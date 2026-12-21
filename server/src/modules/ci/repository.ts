import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export type CiInstallationRow = typeof t.ciInstallations.$inferSelect;
export type InsertCiInstallation = typeof t.ciInstallations.$inferInsert;
export type InsertAgentRun = typeof t.agentRuns.$inferInsert;
export type CiLastRun = { verdict: 'passed' | 'blocked' | 'failed'; ranAt: Date };
export type CiInstallationWithRun = { installation: CiInstallationRow; lastRun: CiLastRun | null };
export type CiRunListRow = typeof t.agentRuns.$inferSelect & { agentName: string | null };

export const CI_RUNS_PER_AGENT = 20;
export const CI_RUNS_PER_WORKSPACE = 100;

/** CI data-access; the only ci file touching drizzle/db schema. Workspace scope goes through `agents`. */
export class CiRepository {
  constructor(private readonly db: Db) {}

  async findConnectedRepo(workspaceId: string, fullName: string) {
    const [row] = await this.db
      .select()
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, fullName)))
      .limit(1);
    return row;
  }

  /** Upsert on (agent_id, repo); never touches installedAt. */
  async upsertInstallation(values: InsertCiInstallation): Promise<CiInstallationRow> {
    const { id: _id, installedAt: _installedAt, ...rest } = values;
    const [row] = await this.db
      .insert(t.ciInstallations)
      .values(values)
      .onConflictDoUpdate({
        target: [t.ciInstallations.agentId, t.ciInstallations.repo],
        set: { ...rest, updatedAt: new Date() },
      })
      .returning();
    return row!;
  }

  async listInstallationsForAgent(workspaceId: string, agentId: string): Promise<CiInstallationWithRun[]> {
    const rows = await this.db
      .select({ installation: t.ciInstallations })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)))
      .orderBy(desc(t.ciInstallations.installedAt));
    return this.withLastRuns(rows.map((r) => r.installation));
  }

  async listInstallationsForWorkspace(
    workspaceId: string,
  ): Promise<(CiInstallationWithRun & { workspaceId: string })[]> {
    const rows = await this.db
      .select({ installation: t.ciInstallations, workspaceId: t.agents.workspaceId })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(eq(t.agents.workspaceId, workspaceId))
      .orderBy(desc(t.ciInstallations.installedAt));
    const withRuns = await this.withLastRuns(rows.map((r) => r.installation));
    return withRuns.map((r, i) => ({ ...r, workspaceId: rows[i]!.workspaceId }));
  }

  /** Already-ingested "runId:attempt" keys for an installation. */
  async knownRunKeys(installationId: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ runId: t.agentRuns.ciRunId, attempt: t.agentRuns.ciRunAttempt })
      .from(t.agentRuns)
      .where(eq(t.agentRuns.ciInstallationId, installationId));
    return new Set(rows.map((r) => `${r.runId}:${r.attempt}`));
  }

  /** One transaction; idempotent on (installation, run_id, attempt). Returns inserted count. */
  async insertCiRuns(rows: { run: InsertAgentRun; trace: unknown }[]): Promise<number> {
    if (rows.length === 0) return 0;
    return this.db.transaction(async (tx) => {
      let inserted = 0;
      for (const { run, trace } of rows) {
        const [ins] = await tx
          .insert(t.agentRuns)
          .values(run)
          .onConflictDoNothing({
            target: [t.agentRuns.ciInstallationId, t.agentRuns.ciRunId, t.agentRuns.ciRunAttempt],
          })
          .returning({ id: t.agentRuns.id });
        if (!ins) continue;
        await tx.insert(t.runTraces).values({ runId: ins.id, trace });
        inserted++;
      }
      return inserted;
    });
  }

  async setRepositoryId(installationId: string, repositoryId: number): Promise<void> {
    await this.db
      .update(t.ciInstallations)
      .set({ repositoryId, updatedAt: new Date() })
      .where(eq(t.ciInstallations.id, installationId));
  }

  async markActive(installationId: string): Promise<void> {
    await this.db
      .update(t.ciInstallations)
      .set({ status: 'active', updatedAt: new Date() })
      .where(eq(t.ciInstallations.id, installationId));
  }

  /** CI runs newest-first, workspace-scoped; optional agent filter. */
  async listCiRuns(
    workspaceId: string,
    opts: { agentId?: string; limit: number },
  ): Promise<CiRunListRow[]> {
    const rows = await this.db
      .select({ run: t.agentRuns, agentName: t.agents.name })
      .from(t.agentRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.source, 'ci'),
          opts.agentId ? eq(t.agentRuns.agentId, opts.agentId) : undefined,
        ),
      )
      .orderBy(desc(t.agentRuns.ranAt))
      .limit(opts.limit);
    return rows.map((r) => ({ ...r.run, agentName: r.agentName }));
  }

  /** Latest CI run (verdict + ranAt) per installation, via DISTINCT ON. */
  private async withLastRuns(installations: CiInstallationRow[]): Promise<CiInstallationWithRun[]> {
    if (installations.length === 0) return [];
    const last = await this.db
      .selectDistinctOn([t.agentRuns.ciInstallationId], {
        installationId: t.agentRuns.ciInstallationId,
        verdict: t.agentRuns.ciVerdict,
        ranAt: t.agentRuns.ranAt,
      })
      .from(t.agentRuns)
      .where(
        and(
          inArray(
            t.agentRuns.ciInstallationId,
            installations.map((i) => i.id),
          ),
          eq(t.agentRuns.source, 'ci'),
        ),
      )
      .orderBy(t.agentRuns.ciInstallationId, desc(t.agentRuns.ranAt));
    const byId = new Map(last.map((l) => [l.installationId, l]));
    return installations.map((installation) => {
      const l = byId.get(installation.id);
      return { installation, lastRun: l?.verdict ? { verdict: l.verdict, ranAt: l.ranAt } : null };
    });
  }
}
