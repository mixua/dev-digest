import { and, asc, count, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { EvalMetrics } from '@devdigest/shared';
import type { AgentSummaryRow, LatestResultRow } from './mappers.js';

export type EvalCaseRow = typeof t.evalCases.$inferSelect;
export type EvalRunRow = typeof t.evalRuns.$inferSelect;
export type EvalResultRow = typeof t.evalRunResults.$inferSelect;
export type InsertEvalCase = typeof t.evalCases.$inferInsert;
export type InsertEvalRun = typeof t.evalRuns.$inferInsert;
export type InsertEvalResult = Omit<typeof t.evalRunResults.$inferInsert, 'id' | 'runId'>;
export type UpdateEvalCase = Partial<
  Pick<EvalCaseRow, 'name' | 'notes' | 'startLine' | 'endLine' | 'expectation' | 'status'>
>;

export interface FinishRun {
  status: EvalRunRow['status'];
  statusReason: string | null;
  metrics: EvalMetrics;
  passed: number;
  total: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
  finishedAt: Date;
}

export interface EvalStore {
  insertCase(values: InsertEvalCase): Promise<{ row: EvalCaseRow; created: boolean }>;
  getCase(ws: string, id: string): Promise<EvalCaseRow | undefined>;
  getCaseBySourceFinding(ws: string, findingId: string): Promise<EvalCaseRow | undefined>;
  listCases(ws: string, agentId: string): Promise<{ row: EvalCaseRow; latest: LatestResultRow | null }[]>;
  confirmedCasesForRun(ws: string, agentId: string): Promise<EvalCaseRow[]>;
  countConfirmed(ws: string, agentId: string): Promise<number>;
  updateCase(ws: string, id: string, patch: UpdateEvalCase): Promise<EvalCaseRow | undefined>;
  deleteCase(ws: string, id: string): Promise<boolean>;

  insertRun(values: InsertEvalRun): Promise<EvalRunRow>;
  insertResult(runId: string, row: InsertEvalResult): Promise<void>;
  insertSkippedResults(runId: string, rows: InsertEvalResult[]): Promise<void>;
  finishRun(runId: string, f: FinishRun): Promise<void>;
  failRun(runId: string, reason: string): Promise<void>;
  activeRun(ws: string, agentId: string, staleAfterMs: number): Promise<EvalRunRow | undefined>;
  /** Atomic idle-check + insert; undefined when a non-stale run is already active. */
  insertRunIfIdle(
    ws: string,
    agentId: string,
    staleAfterMs: number,
    values: InsertEvalRun,
  ): Promise<EvalRunRow | undefined>;
  listRuns(ws: string, agentId: string): Promise<{ run: EvalRunRow; agentName: string | null }[]>;
  getRun(
    ws: string,
    id: string,
  ): Promise<{ run: EvalRunRow; agentName: string | null; results: EvalResultRow[] } | undefined>;
  recentRuns(ws: string, limit: number): Promise<{ run: EvalRunRow; agentName: string | null }[]>;
  agentSummaries(ws: string): Promise<AgentSummaryRow[]>;
}

export class EvalRepository implements EvalStore {
  constructor(private db: Db) {}

  // Cases belong to a live agent: the inner join hides orphans of deleted agents (AC-54).
  private ownedCases(ws: string) {
    return this.db
      .select({ c: t.evalCases })
      .from(t.evalCases)
      .innerJoin(t.agents, and(eq(t.agents.id, t.evalCases.ownerId), eq(t.agents.workspaceId, ws)))
      .$dynamic();
  }

  async insertCase(values: InsertEvalCase) {
    const [inserted] = await this.db
      .insert(t.evalCases)
      .values(values)
      .onConflictDoNothing({ target: t.evalCases.sourceFindingId })
      .returning();
    if (inserted) return { row: inserted, created: true };
    // conflict returns [] — re-select the existing case (AC-9)
    const [existing] = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, values.workspaceId),
          eq(t.evalCases.sourceFindingId, values.sourceFindingId as string),
        ),
      );
    if (!existing) throw new Error('eval case insert conflict without existing row');
    return { row: existing, created: false };
  }

  async getCase(ws: string, id: string) {
    const [r] = await this.ownedCases(ws).where(
      and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id), eq(t.evalCases.ownerKind, 'agent')),
    );
    return r?.c;
  }

  async getCaseBySourceFinding(ws: string, findingId: string) {
    const [r] = await this.ownedCases(ws).where(
      and(
        eq(t.evalCases.workspaceId, ws),
        eq(t.evalCases.sourceFindingId, findingId),
        eq(t.evalCases.ownerKind, 'agent'),
      ),
    );
    return r?.c;
  }

  async listCases(ws: string, agentId: string) {
    const rows = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agentId),
        ),
      )
      .orderBy(asc(t.evalCases.createdAt));
    if (rows.length === 0) return [];
    // latest result per case: newest run, then highest position; includes running runs and skipped rows
    const latest = await this.db
      .selectDistinctOn([t.evalRunResults.caseId], {
        caseId: t.evalRunResults.caseId,
        runId: t.evalRunResults.runId,
        outcome: t.evalRunResults.outcome,
        findings: t.evalRunResults.findings,
      })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRuns.id, t.evalRunResults.runId))
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          inArray(
            t.evalRunResults.caseId,
            rows.map((r) => r.id),
          ),
        ),
      )
      .orderBy(t.evalRunResults.caseId, desc(t.evalRuns.ranAt), desc(t.evalRunResults.position));
    const byCase = new Map(latest.map((l) => [l.caseId, l]));
    return rows.map((row) => ({ row, latest: byCase.get(row.id) ?? null }));
  }

  async confirmedCasesForRun(ws: string, agentId: string) {
    const rows = await this.ownedCases(ws)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agentId),
          eq(t.evalCases.status, 'confirmed'),
        ),
      )
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return rows.map((r) => r.c);
  }

  async countConfirmed(ws: string, agentId: string) {
    const [r] = await this.db
      .select({ n: count() })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.ownerKind, 'agent'),
          eq(t.evalCases.ownerId, agentId),
          eq(t.evalCases.status, 'confirmed'),
        ),
      );
    return r?.n ?? 0;
  }

  async updateCase(ws: string, id: string, patch: UpdateEvalCase) {
    const [row] = await this.db
      .update(t.evalCases)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning();
    return row;
  }

  async deleteCase(ws: string, id: string) {
    const rows = await this.db
      .delete(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id)))
      .returning({ id: t.evalCases.id });
    return rows.length > 0;
  }

  async insertRun(values: InsertEvalRun) {
    const [row] = await this.db.insert(t.evalRuns).values(values).returning();
    if (!row) throw new Error('eval run insert returned no row');
    return row;
  }

  // One row, committed immediately; no transaction spans the run (AC-55).
  async insertResult(runId: string, row: InsertEvalResult) {
    await this.db.insert(t.evalRunResults).values({ ...row, runId });
  }

  async insertSkippedResults(runId: string, rows: InsertEvalResult[]) {
    if (rows.length === 0) return;
    await this.db.insert(t.evalRunResults).values(rows.map((r) => ({ ...r, runId })));
  }

  async finishRun(runId: string, f: FinishRun) {
    await this.db
      .update(t.evalRuns)
      .set({
        status: f.status,
        statusReason: f.statusReason,
        recall: f.metrics.recall,
        precision: f.metrics.precision,
        citationAccuracy: f.metrics.citation_accuracy,
        invalidCitations: f.metrics.invalid_citations,
        unlabeled: f.metrics.unlabeled,
        passed: f.passed,
        total: f.total,
        tokensIn: f.tokensIn,
        tokensOut: f.tokensOut,
        costUsd: f.costUsd,
        durationMs: f.durationMs,
        finishedAt: f.finishedAt,
      })
      .where(eq(t.evalRuns.id, runId));
  }

  // Never touches result rows; only flips a still-running run.
  async failRun(runId: string, reason: string) {
    await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', statusReason: reason, finishedAt: new Date() })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }

  async activeRun(ws: string, agentId: string, staleAfterMs: number) {
    return this.findActive(this.db, ws, agentId, staleAfterMs);
  }

  private async findActive(db: Pick<Db, 'select'>, ws: string, agentId: string, staleAfterMs: number) {
    const cutoff = new Date(Date.now() - staleAfterMs);
    const [row] = await db
      .select()
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.agentId, agentId),
          eq(t.evalRuns.status, 'running'),
          gt(t.evalRuns.ranAt, cutoff),
        ),
      )
      .limit(1);
    return row;
  }

  // Per-agent advisory lock makes check + insert atomic; undefined = a live run exists.
  async insertRunIfIdle(ws: string, agentId: string, staleAfterMs: number, values: InsertEvalRun) {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${agentId}))`);
      if (await this.findActive(tx, ws, agentId, staleAfterMs)) return undefined;
      const [row] = await tx.insert(t.evalRuns).values(values).returning();
      if (!row) throw new Error('eval run insert returned no row');
      return row;
    });
  }

  private runsWithAgent(ws: string) {
    return this.db
      .select({ run: t.evalRuns, agentName: t.agents.name })
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(eq(t.evalRuns.workspaceId, ws))
      .$dynamic();
  }

  async listRuns(ws: string, agentId: string) {
    return this.db
      .select({ run: t.evalRuns, agentName: t.agents.name })
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.agentId, agentId)))
      .orderBy(desc(t.evalRuns.ranAt));
  }

  async getRun(ws: string, id: string) {
    const [head] = await this.runsWithAgent(ws).where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, id)));
    if (!head) return undefined;
    const results = await this.db
      .select()
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, id))
      .orderBy(asc(t.evalRunResults.position));
    return { ...head, results };
  }

  // No case join: dataset isolation is per run (AC-54).
  async recentRuns(ws: string, limit: number) {
    return this.runsWithAgent(ws).orderBy(desc(t.evalRuns.ranAt)).limit(limit);
  }

  async agentSummaries(ws: string): Promise<AgentSummaryRow[]> {
    const caseCounts = await this.db
      .select({
        agentId: t.evalCases.ownerId,
        total: count(),
        confirmed: sql<number>`count(*) filter (where ${t.evalCases.status} = 'confirmed')`.mapWith(Number),
      })
      .from(t.evalCases)
      .innerJoin(t.agents, and(eq(t.agents.id, t.evalCases.ownerId), eq(t.agents.workspaceId, ws)))
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.ownerKind, 'agent')))
      .groupBy(t.evalCases.ownerId);
    if (caseCounts.length === 0) return [];
    const ids = caseCounts.map((c) => c.agentId);

    const agents = await this.db
      .select({ id: t.agents.id, name: t.agents.name, model: t.agents.model })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, ws), inArray(t.agents.id, ids)))
      .orderBy(asc(t.agents.name));
    const runCounts = await this.db
      .select({ agentId: t.evalRuns.agentId, n: count() })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, ws), inArray(t.evalRuns.agentId, ids)))
      .groupBy(t.evalRuns.agentId);
    const latest = await this.db
      .selectDistinctOn([t.evalRuns.agentId])
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, ws), inArray(t.evalRuns.agentId, ids)))
      .orderBy(t.evalRuns.agentId, desc(t.evalRuns.ranAt));

    const cc = new Map(caseCounts.map((c) => [c.agentId, c]));
    const rc = new Map(runCounts.map((r) => [r.agentId, r.n]));
    const lr = new Map(latest.map((r) => [r.agentId, r]));
    return agents.map((a) => ({
      agentId: a.id,
      name: a.name,
      model: a.model,
      casesTotal: cc.get(a.id)?.total ?? 0,
      confirmedTotal: cc.get(a.id)?.confirmed ?? 0,
      runsTotal: rc.get(a.id) ?? 0,
      latestRun: lr.get(a.id) ?? null,
    }));
  }
}
