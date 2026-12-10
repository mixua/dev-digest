import { and, asc, count, desc, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { EvalMetrics } from '@devdigest/shared';
import type { AgentSummaryRow, LatestResultRow, SkillSummaryRow } from './mappers.js';

export type EvalCaseRow = typeof t.evalCases.$inferSelect;
export type EvalRunRow = typeof t.evalRuns.$inferSelect;
export type EvalResultRow = typeof t.evalRunResults.$inferSelect;
export type InsertEvalCase = typeof t.evalCases.$inferInsert;
export type InsertEvalRun = typeof t.evalRuns.$inferInsert;
export type InsertEvalResult = Omit<typeof t.evalRunResults.$inferInsert, 'id' | 'runId'>;
export type UpdateEvalCase = Partial<
  Pick<
    EvalCaseRow,
    'name' | 'notes' | 'startLine' | 'endLine' | 'expectation' | 'status' | 'inputDiff' | 'file' | 'inputMeta'
  >
>;

export interface Owner {
  kind: 'agent' | 'skill';
  id: string;
}
/** Legacy callers pass a bare agent id. */
export type OwnerArg = Owner | string;
const asOwner = (o: OwnerArg): Owner => (typeof o === 'string' ? { kind: 'agent', id: o } : o);

/** Skill runs may also persist control/delta/arm stats (AC-73). */
export interface FinishRunSkillExtras {
  controlMetrics?: EvalMetrics | null;
  deltaMetrics?: unknown;
  armStats?: unknown;
}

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
export type FinishRunArg = FinishRun & FinishRunSkillExtras;

export interface RunWithOwner {
  run: EvalRunRow;
  agentName: string | null;
  skillName: string | null;
}

export interface EvalStore {
  insertCase(values: InsertEvalCase): Promise<{ row: EvalCaseRow; created: boolean }>;
  /** Owner (agent or skill) must still exist; undefined otherwise (AC-76). */
  getCase(ws: string, id: string): Promise<EvalCaseRow | undefined>;
  getConfirmedCaseOfOwner(ws: string, owner: OwnerArg, caseId: string): Promise<EvalCaseRow | undefined>;
  insertManualCase(values: InsertEvalCase): Promise<EvalCaseRow>;
  getCaseBySourceFinding(ws: string, findingId: string): Promise<EvalCaseRow | undefined>;
  listCases(ws: string, owner: OwnerArg): Promise<{ row: EvalCaseRow; latest: LatestResultRow | null }[]>;
  confirmedCasesForRun(ws: string, owner: OwnerArg): Promise<EvalCaseRow[]>;
  countConfirmed(ws: string, owner: OwnerArg): Promise<number>;
  updateCase(ws: string, id: string, patch: UpdateEvalCase): Promise<EvalCaseRow | undefined>;
  deleteCase(ws: string, id: string): Promise<boolean>;

  insertRun(values: InsertEvalRun): Promise<EvalRunRow>;
  insertResult(runId: string, row: InsertEvalResult): Promise<void>;
  insertSkippedResults(runId: string, rows: InsertEvalResult[]): Promise<void>;
  finishRun(runId: string, f: FinishRunArg): Promise<void>;
  failRun(runId: string, reason: string): Promise<void>;
  activeRun(ws: string, owner: OwnerArg, staleAfterMs: number): Promise<EvalRunRow | undefined>;
  /** Atomic idle-check + insert; undefined when a non-stale run is already active. */
  insertRunIfIdle(
    ws: string,
    owner: OwnerArg,
    staleAfterMs: number,
    values: InsertEvalRun,
  ): Promise<EvalRunRow | undefined>;
  listRuns(ws: string, owner: OwnerArg): Promise<RunWithOwner[]>;
  getRun(
    ws: string,
    id: string,
  ): Promise<(RunWithOwner & { results: EvalResultRow[] }) | undefined>;
  /** Agent-owned runs only (B6). */
  recentRuns(ws: string, limit: number): Promise<RunWithOwner[]>;
  agentSummaries(ws: string): Promise<AgentSummaryRow[]>;
  skillSummaries(ws: string): Promise<SkillSummaryRow[]>;
}

export class EvalRepository implements EvalStore {
  constructor(private db: Db) {}

  // Cases belong to a live agent or skill: left joins + owner check hide orphans (AC-54, AC-76).
  private ownedCases(ws: string) {
    return this.db
      .select({ c: t.evalCases })
      .from(t.evalCases)
      .leftJoin(t.agents, and(eq(t.agents.id, t.evalCases.ownerId), eq(t.agents.workspaceId, ws)))
      .leftJoin(t.skills, and(eq(t.skills.id, t.evalCases.ownerId), eq(t.skills.workspaceId, ws)))
      .$dynamic();
  }

  private ownerAlive = () =>
    or(
      and(eq(t.evalCases.ownerKind, 'agent'), sql`${t.agents.id} is not null`),
      and(eq(t.evalCases.ownerKind, 'skill'), sql`${t.skills.id} is not null`),
    );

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
      and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.id, id), this.ownerAlive()),
    );
    return r?.c;
  }

  async getConfirmedCaseOfOwner(ws: string, owner: OwnerArg, caseId: string) {
    const o = asOwner(owner);
    const [r] = await this.ownedCases(ws).where(
      and(
        eq(t.evalCases.workspaceId, ws),
        eq(t.evalCases.id, caseId),
        eq(t.evalCases.ownerKind, o.kind),
        eq(t.evalCases.ownerId, o.id),
        eq(t.evalCases.status, 'confirmed'),
        this.ownerAlive(),
      ),
    );
    return r?.c;
  }

  async insertManualCase(values: InsertEvalCase) {
    const [row] = await this.db
      .insert(t.evalCases)
      .values({ ...values, origin: 'manual', status: 'confirmed', sourceFindingId: null, sourcePrId: null })
      .returning();
    if (!row) throw new Error('manual eval case insert returned no row');
    return row;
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

  async listCases(ws: string, ownerArg: OwnerArg) {
    const owner = asOwner(ownerArg);
    const rows = await this.db
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.ownerKind, owner.kind),
          eq(t.evalCases.ownerId, owner.id),
        ),
      )
      .orderBy(asc(t.evalCases.createdAt));
    if (rows.length === 0) return [];
    // latest result per case across any run scope (AC-13); control-arm rows excluded so skills show treatment (B1)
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
          ne(t.evalRunResults.arm, 'control'),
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

  async confirmedCasesForRun(ws: string, ownerArg: OwnerArg) {
    const owner = asOwner(ownerArg);
    const rows = await this.ownedCases(ws)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.ownerKind, owner.kind),
          eq(t.evalCases.ownerId, owner.id),
          eq(t.evalCases.status, 'confirmed'),
          this.ownerAlive(),
        ),
      )
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return rows.map((r) => r.c);
  }

  async countConfirmed(ws: string, ownerArg: OwnerArg) {
    const owner = asOwner(ownerArg);
    const [r] = await this.db
      .select({ n: count() })
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.workspaceId, ws),
          eq(t.evalCases.ownerKind, owner.kind),
          eq(t.evalCases.ownerId, owner.id),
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

  async finishRun(runId: string, f: FinishRunArg) {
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
        ...(f.controlMetrics !== undefined && { controlMetrics: f.controlMetrics }),
        ...(f.deltaMetrics !== undefined && { deltaMetrics: f.deltaMetrics }),
        ...(f.armStats !== undefined && { armStats: f.armStats }),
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

  async activeRun(ws: string, owner: OwnerArg, staleAfterMs: number) {
    return this.findActive(this.db, ws, asOwner(owner), staleAfterMs);
  }

  private runOwnerEq = (o: Owner) =>
    and(
      eq(t.evalRuns.ownerKind, o.kind),
      eq(o.kind === 'agent' ? t.evalRuns.agentId : t.evalRuns.skillId, o.id),
    );

  private async findActive(db: Pick<Db, 'select'>, ws: string, owner: Owner, staleAfterMs: number) {
    const cutoff = new Date(Date.now() - staleAfterMs);
    const [row] = await db
      .select()
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          this.runOwnerEq(owner),
          eq(t.evalRuns.status, 'running'),
          gt(t.evalRuns.ranAt, cutoff),
        ),
      )
      .limit(1);
    return row;
  }

  // Per-owner advisory lock makes check + insert atomic; undefined = a live run exists.
  async insertRunIfIdle(ws: string, ownerArg: OwnerArg, staleAfterMs: number, values: InsertEvalRun) {
    const owner = asOwner(ownerArg);
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${owner.id}))`);
      if (await this.findActive(tx, ws, owner, staleAfterMs)) return undefined;
      const [row] = await tx.insert(t.evalRuns).values(values).returning();
      if (!row) throw new Error('eval run insert returned no row');
      return row;
    });
  }

  private runsWithOwner(ws: string) {
    return this.db
      .select({ run: t.evalRuns, agentName: t.agents.name, skillName: t.skills.name })
      .from(t.evalRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .leftJoin(t.skills, eq(t.skills.id, t.evalRuns.skillId))
      .where(eq(t.evalRuns.workspaceId, ws))
      .$dynamic();
  }

  async listRuns(ws: string, ownerArg: OwnerArg) {
    const owner = asOwner(ownerArg);
    return this.runsWithOwner(ws)
      .where(and(eq(t.evalRuns.workspaceId, ws), this.runOwnerEq(owner)))
      .orderBy(desc(t.evalRuns.ranAt));
  }

  async getRun(ws: string, id: string) {
    const [head] = await this.runsWithOwner(ws).where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.id, id)));
    if (!head) return undefined;
    const results = await this.db
      .select()
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, id))
      .orderBy(asc(t.evalRunResults.position));
    return { ...head, results };
  }

  // No case join: dataset isolation is per run (AC-54). Agent runs only (B6).
  async recentRuns(ws: string, limit: number) {
    return this.runsWithOwner(ws)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.ownerKind, 'agent'), sql`${t.agents.id} is not null`))
      .orderBy(desc(t.evalRuns.ranAt))
      .limit(limit);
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
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.ownerKind, 'agent'), inArray(t.evalRuns.agentId, ids)))
      .groupBy(t.evalRuns.agentId);
    const latest = await this.db
      .selectDistinctOn([t.evalRuns.agentId])
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.ownerKind, 'agent'),
          eq(t.evalRuns.scope, 'all'),
          inArray(t.evalRuns.agentId, ids),
        ),
      )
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

  async skillSummaries(ws: string): Promise<SkillSummaryRow[]> {
    const caseCounts = await this.db
      .select({
        skillId: t.evalCases.ownerId,
        total: count(),
        confirmed: sql<number>`count(*) filter (where ${t.evalCases.status} = 'confirmed')`.mapWith(Number),
      })
      .from(t.evalCases)
      .innerJoin(t.skills, and(eq(t.skills.id, t.evalCases.ownerId), eq(t.skills.workspaceId, ws)))
      .where(and(eq(t.evalCases.workspaceId, ws), eq(t.evalCases.ownerKind, 'skill')))
      .groupBy(t.evalCases.ownerId);
    if (caseCounts.length === 0) return [];
    const ids = caseCounts.map((c) => c.skillId);

    const skills = await this.db
      .select({ id: t.skills.id, name: t.skills.name })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, ws), inArray(t.skills.id, ids)))
      .orderBy(asc(t.skills.name));
    const runCounts = await this.db
      .select({ skillId: t.evalRuns.skillId, n: count() })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, ws), eq(t.evalRuns.ownerKind, 'skill'), inArray(t.evalRuns.skillId, ids)))
      .groupBy(t.evalRuns.skillId);
    const latest = await this.db
      .selectDistinctOn([t.evalRuns.skillId])
      .from(t.evalRuns)
      .where(
        and(
          eq(t.evalRuns.workspaceId, ws),
          eq(t.evalRuns.ownerKind, 'skill'),
          eq(t.evalRuns.scope, 'all'),
          inArray(t.evalRuns.skillId, ids),
        ),
      )
      .orderBy(t.evalRuns.skillId, desc(t.evalRuns.ranAt));

    const cc = new Map(caseCounts.map((c) => [c.skillId, c]));
    const rc = new Map(runCounts.map((r) => [r.skillId, r.n]));
    const lr = new Map(latest.map((r) => [r.skillId, r]));
    return skills.map((k) => ({
      skillId: k.id,
      name: k.name,
      casesTotal: cc.get(k.id)?.total ?? 0,
      confirmedTotal: cc.get(k.id)?.confirmed ?? 0,
      runsTotal: rc.get(k.id) ?? 0,
      latestRun: lr.get(k.id) ?? null,
    }));
  }
}
