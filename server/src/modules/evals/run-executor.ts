/**
 * RunExecutor — runs the confirmed cases of one agent sequentially, one model call per case.
 * Each case is scored and persisted right after it finishes (AC-55); scoring never calls a model (AC-33).
 */
import type { Finding, LLMProvider } from '@devdigest/shared';
import { EvalPrMeta } from '@devdigest/shared';
import { reviewPullRequest } from '@devdigest/reviewer-core';
import type { PullRow } from '../../db/rows.js';
import { parseUnifiedDiff } from '../_shared/diff-loader.js';
import { taskLine } from '../_shared/review-prompt.js';
import type { EvalCaseRow, EvalStore, InsertEvalResult } from './repository.js';
import { scoreCase, scoreRun, type CaseRun, type ScoredCase } from './scoring.js';
import type { ConfigSnapshot } from './snapshot.js';

export const RUN_TIME_MS = 15 * 60 * 1000;
export const COST_CAP_USD = 2.0;
export const CASE_TIMEOUT_MS = 120_000;
export const CASE_CAP = 50;

type Logger = { info(obj: object, msg: string): void };

export interface ExecutorLimits {
  runTimeMs: number;
  costCapUsd: number;
  caseTimeoutMs: number;
}

export interface ExecutorDeps {
  now: () => number;
  limits: ExecutorLimits;
  logger?: Logger | undefined;
  store: EvalStore;
}

/** Everything the run needs, frozen at start (cases are deep copies). */
export interface RunSnapshot {
  runId: string;
  config: ConfigSnapshot;
  /** Formatted enabled-skill prompt blocks, in order. */
  skillPrompts: string[];
  toRun: EvalCaseRow[];
  overCap: EvalCaseRow[];
}

export const DEFAULT_LIMITS: ExecutorLimits = {
  runTimeMs: RUN_TIME_MS,
  costCapUsd: COST_CAP_USD,
  caseTimeoutMs: CASE_TIMEOUT_MS,
};

const toScored = (c: EvalCaseRow): ScoredCase => ({
  id: c.id,
  expectation: c.expectation,
  file: c.file ?? '',
  start_line: c.startLine ?? 0,
  end_line: c.endLine ?? 0,
});

const snapshotOf = (c: EvalCaseRow) => ({
  name: c.name,
  expectation: c.expectation,
  file: c.file ?? '',
  start_line: c.startLine ?? 0,
  end_line: c.endLine ?? 0,
});

class CaseTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new CaseTimeout()), ms);
  });
  p.catch(() => undefined); // timed-out call keeps running; swallow its late rejection (A9)
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** Safe, payload-free error label (never provider messages or keys). */
const errorReason = (e: unknown): string =>
  e instanceof CaseTimeout
    ? 'timeout'
    : e instanceof Error && e.message === 'diff_unavailable'
      ? 'diff_unavailable'
      : 'model_error';

export class RunExecutor {
  async execute(snap: RunSnapshot, llm: LLMProvider, deps: ExecutorDeps): Promise<void> {
    const { store, limits, logger } = deps;
    const startedAt = deps.now();
    const { runId } = snap;
    const runs: CaseRun[] = [];
    let tokensIn = 0;
    let tokensOut = 0;
    let cost = 0;
    let costKnown = false;
    let agentCalls = 0;
    let errored = 0;
    let capReason: 'time_cap' | 'cost_cap' | null = null;

    const skippedRow = (c: EvalCaseRow, position: number, reason: string): InsertEvalResult => {
      const s = scoreCase(toScored(c), { caseId: c.id, status: 'skipped', kept: [], droppedCount: 0 });
      return {
        caseId: c.id,
        position,
        caseSnapshot: snapshotOf(c),
        outcome: 'skipped',
        passed: false,
        errorReason: reason,
        findings: [],
        missed: s.missed,
        dropped: [],
        tokensIn: 0,
        tokensOut: 0,
        costUsd: null,
        durationMs: 0,
      };
    };

    // over-cap cases are persisted first so the UI shows "skipped", not "never run" (AC-56)
    await store.insertSkippedResults(
      runId,
      snap.overCap.map((c, i) => skippedRow(c, CASE_CAP + i + 1, 'case_cap')),
    );
    for (const c of snap.overCap) runs.push({ caseId: c.id, status: 'skipped', kept: [], droppedCount: 0 });

    for (let i = 0; i < snap.toRun.length; i++) {
      const c = snap.toRun[i]!;
      if (deps.now() - startedAt > limits.runTimeMs) capReason = 'time_cap';
      else if (cost > limits.costCapUsd) capReason = 'cost_cap';
      if (capReason) {
        const reason = capReason;
        const rest = snap.toRun.slice(i);
        await store.insertSkippedResults(
          runId,
          rest.map((r, j) => skippedRow(r, i + j + 1, reason)),
        );
        for (const r of rest) runs.push({ caseId: r.id, status: 'skipped', kept: [], droppedCount: 0 });
        break;
      }

      const caseStart = deps.now();
      let kept: Finding[] = [];
      let dropped: { finding: Finding; reason: string }[] = [];
      let status: CaseRun['status'] = 'executed';
      let reason: string | null = null;
      let tIn = 0;
      let tOut = 0;
      let cUsd: number | null = null;
      try {
        const diff = parseUnifiedDiff(c.inputDiff ?? '');
        if (diff.files.length === 0) throw new Error('diff_unavailable');
        const meta = EvalPrMeta.safeParse(c.inputMeta);
        const m = meta.success ? meta.data : { pr_number: 0, title: '', author: '', description: null };
        agentCalls++;
        // case name/notes/expectation/id never reach the model input (AC-20)
        const out = await withTimeout(
          reviewPullRequest({
            systemPrompt: snap.config.systemPrompt,
            model: snap.config.model,
            diff,
            llm,
            strategy: snap.config.strategy as 'auto' | 'single-pass' | 'map-reduce',
            ...(snap.skillPrompts.length ? { skills: snap.skillPrompts } : {}),
            ...(m.description ? { prDescription: m.description } : {}),
            // ponytail: taskLine reads only number/title/author
            task: taskLine({ number: m.pr_number, title: m.title, author: m.author } as PullRow),
            sessionId: `eval:${runId}:${i}`,
          }),
          limits.caseTimeoutMs,
        );
        kept = out.review.findings;
        dropped = out.dropped;
        tIn = out.tokensIn;
        tOut = out.tokensOut;
        cUsd = out.costUsd;
      } catch (e) {
        status = 'error';
        reason = errorReason(e);
        errored++;
        // server log only (never stored): name + truncated message to diagnose model_error
        const err = e instanceof Error ? e : new Error(String(e));
        logger?.info(
          { run_id: runId, case_position: i + 1, reason, error: err.name, message: err.message.slice(0, 200) },
          'eval case error',
        );
      }

      const run: CaseRun = { caseId: c.id, status, kept, droppedCount: dropped.length };
      const score = scoreCase(toScored(c), run);
      runs.push(run);
      tokensIn += tIn;
      tokensOut += tOut;
      if (cUsd != null) {
        cost += cUsd;
        costKnown = true;
      }
      await store.insertResult(runId, {
        caseId: c.id,
        position: i + 1,
        caseSnapshot: snapshotOf(c),
        outcome: score.outcome,
        passed: score.passed,
        errorReason: reason,
        findings: kept.map((finding, k) => ({ finding, classification: score.classifications[k] })),
        missed: score.missed,
        dropped,
        tokensIn: tIn,
        tokensOut: tOut,
        costUsd: cUsd,
        durationMs: deps.now() - caseStart,
      });
    }

    const all = [...snap.toRun, ...snap.overCap];
    const { metrics, passed, total } = scoreRun(all.map(toScored), runs);
    const attempted = runs.filter((r) => r.status !== 'skipped').length;
    const skipped = runs.length - attempted;
    const status =
      attempted > 0 && errored === attempted
        ? 'failed'
        : capReason || snap.overCap.length
          ? 'partial'
          : 'completed';
    const statusReason =
      status === 'failed' ? 'all_errored' : status === 'partial' ? (capReason ?? 'case_cap') : null;
    const durationMs = deps.now() - startedAt;
    await store.finishRun(runId, {
      status,
      statusReason,
      metrics,
      passed,
      total,
      tokensIn,
      tokensOut,
      costUsd: costKnown ? cost : null,
      durationMs,
      finishedAt: new Date(),
    });
    logger?.info(
      {
        agent_calls: agentCalls,
        scoring_llm_calls: 0,
        cases_total: all.length,
        cases_executed: attempted - errored,
        cases_errored: errored,
        cases_skipped: skipped,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        cost_usd: costKnown ? cost : null,
        duration_ms: durationMs,
      },
      'eval run finished',
    );
  }
}
