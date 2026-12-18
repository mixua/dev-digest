/* Pure formatters for the multi-agent review pages. */
import type { AgentRunEstimate } from "@devdigest/shared";
import { formatCost } from "@/lib/cost";

const NA = "n/a";
const num = (n: number, d: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export function formatDurationMs(ms: number | null | undefined): string {
  return ms == null ? NA : `${num(ms / 1000, 1)}s`;
}

const usd = (v: number) => formatCost(v);

export function formatEstimate(e: AgentRunEstimate | undefined): string {
  if (!e || e.avg_duration_ms == null) return NA;
  return `${formatDurationMs(e.avg_duration_ms)} · ${e.avg_cost_usd == null ? NA : usd(e.avg_cost_usd)}`;
}

/** Total line for the selected agents' estimates (AC-18). */
export function formatTotalLine(estimates: Array<AgentRunEstimate | undefined>): string {
  const withHistory = estimates.filter(
    (e): e is AgentRunEstimate => !!e && e.avg_duration_ms != null,
  );
  if (withHistory.length === 0) return `≈ ${NA} · parallel fan-out`;
  const maxMs = Math.max(...withHistory.map((e) => e.avg_duration_ms as number));
  const cost = withHistory.reduce((s, e) => s + (e.avg_cost_usd ?? 0), 0);
  const missing = estimates.length - withHistory.length;
  return [
    `≈ ${formatDurationMs(maxMs)}`,
    usd(cost),
    "parallel fan-out",
    ...(missing > 0 ? [`${missing} without history`] : []),
  ].join(" · ");
}
