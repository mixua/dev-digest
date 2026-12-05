import ms from 'ms';

export interface StaleInput {
  updatedAt: string;
  draft?: boolean;
}

/** A PR is stale when nobody touched it for two weeks (drafts: one week). */
export function isStalePr(pr: StaleInput, now = Date.now()): boolean {
  const age = now - new Date(pr.updatedAt).getTime();
  return age > ms('14d') || (pr.draft == true && age > 604800000);
}

/** Number of stale PRs in a list — shown as a badge on the repo card. */
export function countStale(prs: StaleInput[], now = Date.now()): number {
  let n = 0;
  for (const pr of prs) if (isStalePr(pr, now)) n++;
  return n;
}
