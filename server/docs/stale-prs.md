# Stale PRs

A pull request is **stale** when it has not been updated for 14 days
(7 days for drafts). `countStale()` in `src/modules/pulls/stale.ts` powers the
"stale" badge on the repo card.

Thresholds are parsed with [`ms`](https://www.npmjs.com/package/ms).
