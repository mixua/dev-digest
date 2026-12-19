import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';

type AgentRunRow = typeof t.agentRuns.$inferSelect;

/** Insert the parent multi-run + one `running` child agent_run per agent, atomically. */
export async function createMultiRun(
  db: Db,
  input: {
    workspaceId: string;
    prId: string;
    agents: { id: string; name: string; provider: string | null; model: string | null }[];
  },
): Promise<{ id: string; runs: { run_id: string; agent_id: string; agent_name: string }[] }> {
  return db.transaction(async (tx) => {
    const [parent] = await tx
      .insert(t.multiAgentRuns)
      .values({ workspaceId: input.workspaceId, prId: input.prId })
      .returning({ id: t.multiAgentRuns.id });
    const runs: { run_id: string; agent_id: string; agent_name: string }[] = [];
    for (const a of input.agents) {
      const [row] = await tx
        .insert(t.agentRuns)
        .values({
          workspaceId: input.workspaceId,
          agentId: a.id,
          prId: input.prId,
          provider: a.provider,
          model: a.model,
          status: 'running',
          source: 'local',
          multiAgentRunId: parent!.id,
        })
        .returning({ id: t.agentRuns.id });
      runs.push({ run_id: row!.id, agent_id: a.id, agent_name: a.name });
    }
    return { id: parent!.id, runs };
  });
}

/** Parent multi-run + its PR + repo name, workspace-scoped. */
export async function getMultiRun(db: Db, workspaceId: string, id: string) {
  const [row] = await db
    .select({
      id: t.multiAgentRuns.id,
      prId: t.multiAgentRuns.prId,
      ranAt: t.multiAgentRuns.ranAt,
      prNumber: t.pullRequests.number,
      prTitle: t.pullRequests.title,
      headSha: t.pullRequests.headSha,
      repoId: t.pullRequests.repoId,
      repoFullName: t.repos.fullName,
    })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
    .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.id, id)));
  return row;
}

/** Child runs of a multi-run with the agent name (null when the agent was deleted). */
export async function childRuns(
  db: Db,
  multiRunId: string,
): Promise<{ run: AgentRunRow; agentName: string | null }[]> {
  return db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(eq(t.agentRuns.multiAgentRunId, multiRunId));
}

/** Reviews (+ findings, + eval-case link) produced by the given runs. */
export async function reviewsForRuns(
  db: Db,
  runIds: string[],
): Promise<
  {
    review: typeof t.reviews.$inferSelect;
    findings: (typeof t.findings.$inferSelect & { evalCaseId: string | null })[];
  }[]
> {
  if (runIds.length === 0) return [];
  const reviews = await db
    .select()
    .from(t.reviews)
    .where(inArray(t.reviews.runId, runIds))
    .orderBy(desc(t.reviews.createdAt));
  if (reviews.length === 0) return [];
  const ids = reviews.map((r) => r.id);
  const joined = await db
    .select({ finding: t.findings, evalCaseId: t.evalCases.id })
    .from(t.findings)
    .leftJoin(t.evalCases, eq(t.evalCases.sourceFindingId, t.findings.id))
    .where(inArray(t.findings.reviewId, ids));
  // one row per finding: first linked eval case wins
  const seen = new Set<string>();
  const findings = joined
    .filter((j) => !seen.has(j.finding.id) && !!seen.add(j.finding.id))
    .map((j) => ({ ...j.finding, evalCaseId: j.evalCaseId }));
  return reviews.map((review) => ({
    review,
    findings: findings.filter((f) => f.reviewId === review.id),
  }));
}

/** Most recent multi-run of the workspace (optionally of one PR). */
export async function latestMultiRun(db: Db, workspaceId: string, prId?: string) {
  const [row] = await db
    .select({
      id: t.multiAgentRuns.id,
      pr_id: t.multiAgentRuns.prId,
      pr_number: t.pullRequests.number,
      repo_id: t.pullRequests.repoId,
    })
    .from(t.multiAgentRuns)
    .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.multiAgentRuns.prId))
    .where(
      and(
        eq(t.multiAgentRuns.workspaceId, workspaceId),
        ...(prId ? [eq(t.multiAgentRuns.prId, prId)] : []),
      ),
    )
    .orderBy(desc(t.multiAgentRuns.ranAt))
    .limit(1);
  return row ?? null;
}

/** An agent's last `limit` completed runs, newest first. */
export async function recentDoneRuns(
  db: Db,
  workspaceId: string,
  agentId: string,
  limit: number,
): Promise<{ durationMs: number | null; costUsd: number | null }[]> {
  return db
    .select({ durationMs: t.agentRuns.durationMs, costUsd: t.agentRuns.costUsd })
    .from(t.agentRuns)
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.agentId, agentId),
        eq(t.agentRuns.status, 'done'),
      ),
    )
    .orderBy(desc(t.agentRuns.ranAt))
    .limit(limit);
}
