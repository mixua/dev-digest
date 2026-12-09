const agentKey = (r: { prId: string; agentId: string | null }) => `${r.prId}:${r.agentId ?? 'none'}`;

/** Rows newest-first → per PR, the newest review id of each agent. */
export function latestReviewIdsPerAgent(
  rows: { id: string; prId: string; agentId: string | null }[],
): Map<string, string[]> {
  const seen = new Set<string>();
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const key = agentKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    const ids = out.get(r.prId) ?? [];
    ids.push(r.id);
    out.set(r.prId, ids);
  }
  return out;
}
