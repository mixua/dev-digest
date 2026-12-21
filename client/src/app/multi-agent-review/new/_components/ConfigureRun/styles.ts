import type { CSSProperties } from "react";

export const s = {
  root: { padding: "24px 28px 40px", maxWidth: 640, margin: "0 auto" },
  h1: { fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" },
  subtitle: { fontSize: 13, color: "var(--text-secondary)", marginTop: 4, marginBottom: 22 },
  stepHead: { display: "flex", alignItems: "center", gap: 10, marginBottom: 10 },
  badge: { width: 22, height: 22, borderRadius: 99, fontSize: 12, fontWeight: 700, display: "grid", placeItems: "center" },
  stepTitle: { fontSize: 13.5, fontWeight: 600 },
  selectAll: { marginLeft: "auto", border: "none", background: "transparent", color: "var(--accent-text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" },
  body: { marginLeft: 32, marginBottom: 24 },
  list: { marginLeft: 32, display: "flex", flexDirection: "column", gap: 8 },
  empty: { marginLeft: 32, padding: "34px 20px", borderRadius: 10, border: "1px dashed var(--border-strong)", background: "var(--bg-elevated)", textAlign: "center" },
  emptyTitle: { fontSize: 14, fontWeight: 600 },
  emptyBody: { fontSize: 12.5, color: "var(--text-muted)", marginTop: 5, lineHeight: 1.5 },
  runBar: { display: "flex", alignItems: "center", gap: 14, marginTop: 26, marginLeft: 32 },
  total: { fontSize: 11.5, color: "var(--text-muted)" },
  card: { display: "flex", alignItems: "flex-start", gap: 12, padding: "12px 14px", borderRadius: 9, cursor: "pointer", width: "100%" },
  cardName: { fontSize: 13.5, fontWeight: 600 },
  cardDesc: { fontSize: 11.5, color: "var(--text-muted)", marginTop: 3, lineHeight: 1.45 },
  cardEst: { fontSize: 10.5, color: "var(--text-muted)", whiteSpace: "nowrap", flexShrink: 0 },
  error: { marginLeft: 32, marginTop: 10, fontSize: 12, color: "var(--crit)" },
} satisfies Record<string, CSSProperties>;
