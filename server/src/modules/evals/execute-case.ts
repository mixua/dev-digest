// One model call for one case: timeout + grounding via reviewPullRequest, safe error label.
import type { Finding, LLMProvider, UnifiedDiff } from '@devdigest/shared';
import { reviewPullRequest } from '@devdigest/reviewer-core';

export interface ExecuteCaseInput {
  systemPrompt: string;
  model: string;
  strategy: 'auto' | 'single-pass' | 'map-reduce';
  skills?: string[] | undefined;
  diff: UnifiedDiff;
  task: string;
  prDescription?: string | undefined;
  sessionId: string;
}

export interface ExecuteCaseResult {
  status: 'executed' | 'error';
  reason: string | null;
  kept: Finding[];
  dropped: { finding: Finding; reason: string }[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  durationMs: number;
}

export class CaseTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new CaseTimeout()), ms);
  });
  p.catch(() => undefined); // timed-out call keeps running; swallow its late rejection (A9)
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/** Safe, payload-free error label (never provider messages or keys). */
export const errorReason = (e: unknown): string =>
  e instanceof CaseTimeout
    ? 'timeout'
    : e instanceof Error && e.message === 'diff_unavailable'
      ? 'diff_unavailable'
      : 'model_error';

export async function executeCase(
  input: ExecuteCaseInput,
  llm: LLMProvider,
  timeoutMs: number,
  onError?: (e: unknown) => void, // server-log hook; the result itself stays payload-free
): Promise<ExecuteCaseResult> {
  const start = Date.now();
  try {
    const out = await withTimeout(
      reviewPullRequest({
        systemPrompt: input.systemPrompt,
        model: input.model,
        diff: input.diff,
        llm,
        strategy: input.strategy,
        ...(input.skills?.length ? { skills: input.skills } : {}),
        ...(input.prDescription ? { prDescription: input.prDescription } : {}),
        task: input.task,
        sessionId: input.sessionId,
      }),
      timeoutMs,
    );
    return {
      status: 'executed', reason: null, kept: out.review.findings, dropped: out.dropped,
      tokensIn: out.tokensIn, tokensOut: out.tokensOut, costUsd: out.costUsd, durationMs: Date.now() - start,
    };
  } catch (e) {
    onError?.(e);
    return {
      status: 'error', reason: errorReason(e), kept: [], dropped: [],
      tokensIn: 0, tokensOut: 0, costUsd: null, durationMs: Date.now() - start,
    };
  }
}
