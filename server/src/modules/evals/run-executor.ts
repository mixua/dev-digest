/**
 * RunExecutor — runs the confirmed cases of one agent sequentially, one model call per case.
 * Each case is scored and persisted right after it finishes (AC-55); scoring never calls a model (AC-33).
 */
import type { LLMProvider } from '@devdigest/shared';
import { parseUnifiedDiff } from '../_shared/diff-loader.js';
import { buildCaseInput } from './case-input.js';
import { executeCase, type ExecuteCaseResult } from './execute-case.js';
import type { EvalCaseRow, EvalStore, InsertEvalResult } from './repository.js';
import { deltaMetrics, scoreCase, scoreRun, type CaseRun, type RunScore, type ScoredCase } from './scoring.js';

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

export type Arm = 'agent' | 'control' | 'treatment';

/** One model configuration the run executes per case (agent run = 1 arm; skill run = control + treatment). */
export interface ArmSpec {
  arm: Arm;
  systemPrompt: string;
  model: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  /** Formatted skill prompt blocks, in order. */
  skillPrompts: string[];
}

/** Everything the run needs, frozen at start (cases are deep copies). */
export interface RunSnapshot {
  runId: string;
  arms: ArmSpec[];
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

export class RunExecutor {
  async execute(snap: RunSnapshot, llm: LLMProvider, deps: ExecutorDeps): Promise<void> {
    const { store, limits, logger } = deps;
    const startedAt = deps.now();
    const { runId, arms } = snap;
    const runs = new Map<Arm, CaseRun[]>(arms.map((a) => [a.arm, []]));
    const stats = new Map(arms.map((a) => [a.arm, { tokensIn: 0, tokensOut: 0, cost: 0, costKnown: false }]));
    let agentCalls = 0;
    let errored = 0;
    let capReason: 'time_cap' | 'cost_cap' | null = null;

    const skippedRow = (c: EvalCaseRow, arm: Arm, position: number, reason: string): InsertEvalResult => {
      const s = scoreCase(toScored(c), { caseId: c.id, status: 'skipped', kept: [], droppedCount: 0 });
      return {
        caseId: c.id,
        position,
        arm,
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
    const skip = async (cases: EvalCaseRow[], armList: ArmSpec[], firstPos: number, reason: string) => {
      await store.insertSkippedResults(
        runId,
        cases.flatMap((c, j) => armList.map((a) => skippedRow(c, a.arm, firstPos + j, reason))),
      );
      for (const c of cases)
        for (const a of armList) runs.get(a.arm)!.push({ caseId: c.id, status: 'skipped', kept: [], droppedCount: 0 });
    };

    // over-cap cases are persisted first so the UI shows "skipped", not "never run" (AC-56)
    await skip(snap.overCap, arms, CASE_CAP + 1, 'case_cap');

    // the time/cost caps are checked before EVERY call; the cost cap covers all arms (AC-75)
    const checkCaps = () => {
      const cost = [...stats.values()].reduce((n, x) => n + x.cost, 0);
      if (deps.now() - startedAt > limits.runTimeMs) capReason = 'time_cap';
      else if (cost > limits.costCapUsd) capReason = 'cost_cap';
    };

    outer: for (let i = 0; i < snap.toRun.length; i++) {
      const c = snap.toRun[i]!;
      for (let k = 0; k < arms.length; k++) {
        const spec = arms[k]!;
        checkCaps();
        if (capReason) {
          // remaining arms of this case, then every later case
          await skip([c], arms.slice(k), i + 1, capReason);
          await skip(snap.toRun.slice(i + 1), arms, i + 2, capReason);
          break outer;
        }

        let res: ExecuteCaseResult;
        const caseStart = deps.now();
        const diff = parseUnifiedDiff(c.inputDiff ?? '');
        if (diff.files.length === 0) {
          res = { status: 'error', reason: 'diff_unavailable', kept: [], dropped: [], tokensIn: 0, tokensOut: 0, costUsd: null, durationMs: 0 };
        } else {
          agentCalls++;
          // case name/notes/expectation/id never reach the model input (AC-20)
          const input = buildCaseInput(c);
          res = await executeCase(
            {
              systemPrompt: spec.systemPrompt,
              model: spec.model,
              strategy: spec.strategy,
              skills: spec.skillPrompts,
              diff,
              task: input.task,
              prDescription: input.prDescription,
              sessionId: `eval:${runId}:${i}${spec.arm === 'agent' ? '' : `:${spec.arm}`}`,
            },
            llm,
            limits.caseTimeoutMs,
            // server log only (never stored): name + truncated message to diagnose model_error
            (e) =>
              logger?.info(
                {
                  run_id: runId, case_position: i + 1, arm: spec.arm,
                  error: e instanceof Error ? e.name : 'Error',
                  message: (e instanceof Error ? e.message : String(e)).slice(0, 200),
                },
                'eval case error detail',
              ),
          );
        }
        if (res.status === 'error') {
          errored++;
          logger?.info({ run_id: runId, case_position: i + 1, arm: spec.arm, reason: res.reason }, 'eval case error');
        }

        const run: CaseRun = { caseId: c.id, status: res.status, kept: res.kept, droppedCount: res.dropped.length };
        const score = scoreCase(toScored(c), run);
        runs.get(spec.arm)!.push(run);
        const st = stats.get(spec.arm)!;
        st.tokensIn += res.tokensIn;
        st.tokensOut += res.tokensOut;
        if (res.costUsd != null) {
          st.cost += res.costUsd;
          st.costKnown = true;
        }
        await store.insertResult(runId, {
          caseId: c.id,
          position: i + 1,
          arm: spec.arm,
          caseSnapshot: snapshotOf(c),
          outcome: score.outcome,
          passed: score.passed,
          errorReason: res.reason,
          findings: res.kept.map((finding, n) => ({ finding, classification: score.classifications[n] })),
          missed: score.missed,
          dropped: res.dropped,
          tokensIn: res.tokensIn,
          tokensOut: res.tokensOut,
          costUsd: res.costUsd,
          durationMs: deps.now() - caseStart,
        });
      }
    }

    const all = [...snap.toRun, ...snap.overCap];
    const scored = new Map<Arm, RunScore>(arms.map((a) => [a.arm, scoreRun(all.map(toScored), runs.get(a.arm)!)]));
    const allRuns = [...runs.values()].flat();
    const attempted = allRuns.filter((r) => r.status !== 'skipped').length;
    const skipped = allRuns.length - attempted;
    const status =
      attempted > 0 && errored === attempted
        ? 'failed'
        : capReason || snap.overCap.length
          ? 'partial'
          : 'completed';
    const statusReason =
      status === 'failed' ? 'all_errored' : status === 'partial' ? (capReason ?? 'case_cap') : null;
    const durationMs = deps.now() - startedAt;
    const sum = (f: (x: { tokensIn: number; tokensOut: number; cost: number }) => number) =>
      [...stats.values()].reduce((n, x) => n + f(x), 0);
    const costKnown = [...stats.values()].some((x) => x.costKnown);
    const cost = sum((x) => x.cost);
    const tokensIn = sum((x) => x.tokensIn);
    const tokensOut = sum((x) => x.tokensOut);

    // headline columns hold the agent arm, or the treatment arm of a skill run
    const head = scored.get('treatment') ?? scored.get('agent')!;
    const control = scored.get('control');
    const armStat = (arm: Arm) => {
      const sc = scored.get(arm)!;
      const st = stats.get(arm)!;
      return { passed: sc.passed, total: sc.total, tokens_in: st.tokensIn, tokens_out: st.tokensOut, cost_usd: st.costKnown ? st.cost : null };
    };
    await store.finishRun(runId, {
      status,
      statusReason,
      metrics: head.metrics,
      passed: head.passed,
      total: head.total,
      tokensIn,
      tokensOut,
      costUsd: costKnown ? cost : null,
      durationMs,
      finishedAt: new Date(),
      ...(control && {
        controlMetrics: control.metrics,
        deltaMetrics: deltaMetrics(head.metrics, control.metrics),
        armStats: { control: armStat('control'), treatment: armStat('treatment') },
      }),
    });
    logger?.info(
      {
        agent_calls: agentCalls,
        scoring_llm_calls: 0,
        cases_total: all.length * arms.length,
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
