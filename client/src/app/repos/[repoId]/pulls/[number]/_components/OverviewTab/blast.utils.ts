import type { BlastRadius } from "@devdigest/shared";

export interface BlastStats {
  symbols: number;
  callers: number;
  endpoints: number;
  crons: number;
}

export function blastStats(b: BlastRadius): BlastStats {
  return {
    symbols: b.changed_symbols.length,
    callers: b.downstream.reduce((n, d) => n + d.callers.length, 0),
    endpoints: new Set(b.downstream.flatMap((d) => d.endpoints_affected)).size,
    crons: new Set(b.downstream.flatMap((d) => d.crons_affected)).size,
  };
}
