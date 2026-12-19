import type { CSSProperties } from "react";

export const s = {
  root: { position: "relative", display: "inline-block" },
  panel: {
    position: "absolute",
    top: "calc(100% + 6px)",
    right: 0,
    width: 300,
    zIndex: 50,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 9,
    boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
    overflow: "hidden",
  },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px" },
  title: { fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)" },
  clear: { border: "none", background: "transparent", color: "var(--accent-text)", fontSize: 12, cursor: "pointer", fontFamily: "inherit" },
  list: { display: "flex", flexDirection: "column", gap: 2, padding: "2px 14px 10px", maxHeight: 260, overflowY: "auto" },
  row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "4px 0" },
  estimate: { fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" },
  warn: { display: "flex", gap: 6, padding: "8px 14px", fontSize: 12, color: "var(--text-muted)", borderBottom: "1px solid var(--border)" },
  empty: { padding: "4px 14px 12px", fontSize: 13, color: "var(--text-muted)" },
  runBar: { padding: "10px 14px", borderTop: "1px solid var(--border)" },
  link: { display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "10px 14px", border: "none", borderTop: "1px solid var(--border)", background: "transparent", color: "var(--text-muted)", fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", textAlign: "left" },
  error: { padding: "0 14px 10px", fontSize: 12, color: "var(--crit)" },
} satisfies Record<string, CSSProperties>;
