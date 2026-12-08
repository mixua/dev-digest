import type { CSSProperties } from "react";

export const s = {
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
    gap: 20,
    alignItems: "start",
  } satisfies CSSProperties,
} as const;

export const brief = {
  list: { display: "flex", flexDirection: "column", gap: 8, listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  summary: { fontSize: 14, color: "var(--text-secondary)", margin: 0, lineHeight: 1.6 } satisfies CSSProperties,
  sev: { fontSize: 12, fontWeight: 700 } satisfies CSSProperties,
  refs: { fontFamily: "var(--font-mono, monospace)", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  mono: { fontFamily: "var(--font-mono, monospace)", fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  riskBtn: {
    background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", cursor: "pointer", textAlign: "left",
  } satisfies CSSProperties,
  banner: {
    display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 12px",
    borderRadius: 8, fontSize: 13, color: "var(--warn)", background: "var(--warn-bg)",
  } satisfies CSSProperties,
} as const;

export const blast = {
  stats: {
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    fontSize: 13,
    color: "var(--text-secondary)",
    marginBottom: 12,
  } satisfies CSSProperties,
  stat: { display: "inline-flex", alignItems: "center", gap: 5 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  banner: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
    padding: "8px 12px",
    marginBottom: 12,
    borderRadius: 8,
    fontSize: 13,
    color: "var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  rows: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
  rowHead: { display: "flex", alignItems: "center", gap: 8, fontSize: 13 } satisfies CSSProperties,
  chevron: {
    background: "none",
    border: 0,
    padding: 0,
    cursor: "pointer",
    color: "var(--text-muted)",
    display: "inline-flex",
  } satisfies CSSProperties,
  count: { marginLeft: "auto", color: "var(--text-muted)", fontSize: 12 } satisfies CSSProperties,
  callers: {
    listStyle: "none",
    margin: "6px 0 0 22px",
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 3,
    fontSize: 12,
  } satisfies CSSProperties,
  caller: { display: "flex", gap: 6, alignItems: "center" } satisfies CSSProperties,
  link: { color: "var(--text-secondary)", textDecoration: "none" } satisfies CSSProperties,
  chips: { display: "flex", flexWrap: "wrap", gap: 6, margin: "6px 0 0 22px" } satisfies CSSProperties,
} as const;
