import type { BlastRadius } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';

// Types derived from the facade (no import from modules/repo-intel/*).
type BlastResult = Awaited<ReturnType<Container['repoIntel']['getBlastRadius']>>;
type IndexState = Awaited<ReturnType<Container['repoIntel']['getIndexState']>>;
type DegradedReason = NonNullable<BlastResult['reason']>;

export type BlastContext = {
  flagOn: boolean;
  indexStatus: IndexState['status'] | null;
  indexReason?: DegradedReason;
};

export type Degraded = { degraded: boolean; reason?: DegradedReason };

// First match wins: flag, facade reason, index failed/partial, facade degraded.
export function resolveDegraded(result: BlastResult, ctx: BlastContext): Degraded {
  if (!ctx.flagOn) return { degraded: true, reason: 'flag_off' };
  if (result.degraded && result.reason && result.reason !== 'no_data') {
    return { degraded: true, reason: result.reason };
  }
  if (ctx.indexStatus === 'failed') return { degraded: true, reason: 'index_failed' };
  if (ctx.indexStatus === 'partial') return { degraded: true, reason: 'index_partial' };
  if (result.degraded) {
    return { degraded: true, reason: ctx.indexReason ?? result.reason ?? 'no_data' };
  }
  return { degraded: false };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Group = {
  symbol: string;
  callers: { name: string; file: string; line: number; rank: number }[];
  endpoints: string[];
  crons: string[];
  maxRank: number;
};

export function mapBlastResult(result: BlastResult, ctx: BlastContext): BlastRadius {
  const declFiles = new Map<string, Set<string>>();
  for (const s of result.changedSymbols) {
    if (!declFiles.has(s.name)) declFiles.set(s.name, new Set());
    declFiles.get(s.name)!.add(s.file);
  }

  const byVia = new Map<string, Group['callers']>();
  const seen = new Set<string>();
  for (const c of result.callers) {
    if (declFiles.get(c.viaSymbol)?.has(c.file)) continue;
    const key = `${c.viaSymbol}|${c.file}|${c.symbol}|${c.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!byVia.has(c.viaSymbol)) byVia.set(c.viaSymbol, []);
    byVia.get(c.viaSymbol)!.push({ name: c.symbol, file: c.file, line: c.line, rank: c.rank });
  }

  const names = [...new Set([...declFiles.keys(), ...byVia.keys()])];
  const groups: Group[] = names.map((symbol) => {
    const callers = (byVia.get(symbol) ?? []).sort(
      (a, b) => b.rank - a.rank || cmp(a.file, b.file) || a.line - b.line,
    );
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const f of new Set(callers.map((c) => c.file))) {
      const facts = result.factsByFile?.[f];
      facts?.endpoints.forEach((e) => endpoints.add(e));
      facts?.crons.forEach((k) => crons.add(k));
    }
    return {
      symbol,
      callers,
      endpoints: [...endpoints].sort(),
      crons: [...crons].sort(),
      maxRank: callers.reduce((m, c) => Math.max(m, c.rank), 0),
    };
  });
  groups.sort(
    (a, b) => b.maxRank - a.maxRank || b.callers.length - a.callers.length || cmp(a.symbol, b.symbol),
  );

  const changed: BlastRadius['changed_symbols'] = [];
  const changedSeen = new Set<string>();
  for (const g of groups) {
    for (const s of result.changedSymbols) {
      const key = `${s.name}|${s.file}`;
      if (s.name !== g.symbol || changedSeen.has(key)) continue;
      changedSeen.add(key);
      changed.push({ name: s.name, file: s.file, kind: s.kind });
    }
  }

  const callerCount = groups.reduce((n, g) => n + g.callers.length, 0);
  const allEndpoints = new Set(groups.flatMap((g) => g.endpoints));
  const allCrons = new Set(groups.flatMap((g) => g.crons));
  const summary = [
    plural(changed.length, 'symbol'),
    plural(callerCount, 'caller'),
    plural(allEndpoints.size, 'endpoint'),
    plural(allCrons.size, 'cron'),
  ].join(' · ');

  const d = resolveDegraded(result, ctx);
  return {
    changed_symbols: changed,
    downstream: groups.map((g) => ({
      symbol: g.symbol,
      callers: g.callers.map(({ name, file, line }) => ({ name, file, line })),
      endpoints_affected: g.endpoints,
      crons_affected: g.crons,
    })),
    summary,
    degraded: d.degraded,
    ...(d.reason ? { degraded_reason: d.reason } : {}),
  };
}
