/**
 * Blast-radius shaping — pure, no I/O. Compacts BlastRadius into a small,
 * agent-friendly payload (callers as "file:line (name)").
 */

import type { BlastRadius } from '@devdigest/shared';

export type ShapedBlast = {
  pr: string;
  summary: string;
  degraded: boolean;
  degraded_reason?: string;
  warning?: string;
  downstream: {
    symbol: string;
    callers: string[];
    endpoints: string[];
    crons: string[];
  }[];
};

export function shapeBlast(
  b: BlastRadius,
  ctx: { repo: string; pr: number; repoId: string },
): ShapedBlast {
  const degraded = b.degraded === true;
  const out: ShapedBlast = {
    pr: `${ctx.repo}#${ctx.pr}`,
    summary: b.summary,
    degraded,
    downstream: b.downstream.map((d) => ({
      symbol: d.symbol,
      callers: d.callers.map((c) => `${c.file}:${c.line} (${c.name})`),
      endpoints: d.endpoints_affected,
      crons: d.crons_affected,
    })),
  };
  if (degraded) {
    const reason = b.degraded_reason ?? 'unknown';
    out.degraded_reason = reason;
    out.warning = `Index incomplete (${reason}): results may be missing callers. Refresh with POST /repos/${ctx.repoId}/resync, then retry.`;
  }
  return out;
}
