/* Pure formatters for the multi-agent review pages. */
import type { AgentRunEstimate } from "@devdigest/shared";
import { formatCost } from "@/lib/cost";

/** next-intl translator scoped to the "multiAgentReview" namespace. */
export type T = (key: string, values?: Record<string, string | number>) => string;

const num = (n: number, d: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export function formatDurationMs(ms: number | null | undefined, na: string): string {
  return ms == null ? na : `${num(ms / 1000, 1)}s`;
}

export function formatEstimate(e: AgentRunEstimate | undefined, t: T): string {
  const na = t("common.na");
  if (!e || e.avg_duration_ms == null) return na;
  return `${formatDurationMs(e.avg_duration_ms, na)} · ${e.avg_cost_usd == null ? na : formatCost(e.avg_cost_usd)}`;
}

/** Total line for the selected agents' estimates (AC-18). */
export function formatTotalLine(estimates: Array<AgentRunEstimate | undefined>, t: T): string {
  const na = t("common.na");
  const withHistory = estimates.filter(
    (e): e is AgentRunEstimate => !!e && e.avg_duration_ms != null,
  );
  if (withHistory.length === 0) return t("configure.total", { time: t("configure.totalApprox", { time: na }), cost: na });
  const maxMs = Math.max(...withHistory.map((e) => e.avg_duration_ms as number));
  const cost = withHistory.reduce((s, e) => s + (e.avg_cost_usd ?? 0), 0);
  const missing = estimates.length - withHistory.length;
  const total = t("configure.total", {
    time: t("configure.totalApprox", { time: formatDurationMs(maxMs, na) }),
    cost: formatCost(cost),
  });
  return missing > 0 ? `${total} · ${t("configure.withoutHistory", { count: missing })}` : total;
}
