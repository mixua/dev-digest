/** Constants for the DiffViewer. */

/** Files with this many or fewer changed lines start expanded. */
export const AUTO_EXPAND_MAX_LINES = 200;

/** Matches a unified-diff hunk header, e.g. `@@ -1,2 +1,3 @@`. */
export const HUNK_HEADER_RE = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Smart Diff role → accent colour (CSS vars only). */
export const ROLE_COLOR: Record<string, string> = {
  core: "var(--sugg)",
  tests: "var(--ok)",
  wiring: "var(--warn)",
  docs: "var(--info)",
  boilerplate: "var(--text-muted)",
};

/** Roles whose group starts collapsed. */
export const COLLAPSED_ROLES = ["docs", "boilerplate"];
