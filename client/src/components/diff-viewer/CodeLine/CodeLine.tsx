/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import type { ReactNode } from "react";
import type { FindingRecord } from "@devdigest/shared";
import { SEV, SeverityBadge } from "@devdigest/ui";
import { commentTargetFor, worstSeverity, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import { s, lineRowFor, lineSignFor, withStripe } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  findings,
  renderFinding,
  focused,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  findings?: FindingRecord[];
  renderFinding?: (f: FindingRecord) => ReactNode;
  /** Deep-link target: scrolled into view on mount (best effort). */
  focused?: boolean;
}) {
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  React.useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView?.({ block: "center" });
  }, [focused]);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const worst = findings && findings.length > 0 ? worstSeverity(findings) : null;
  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const showAdd = hover && !!target && !composing;

  return (
    <div
      ref={rowRef}
      id={ln.newNo != null ? `diff-line-${encodeURIComponent(path)}-${ln.newNo}` : undefined}
      data-line={ln.newNo ?? undefined}
      style={cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div style={worst ? withStripe(lineRowFor(ln.kind), SEV[worst].c) : lineRowFor(ln.kind)}>
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {worst && (
          <span style={s.rowBadge}>
            <SeverityBadge severity={worst} compact />
          </span>
        )}
      </div>

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {renderFinding && findings && findings.length > 0 && commenting?.showComments !== false && (
        <div style={s.findingsRail}>
          {findings.map((f) => (
            <React.Fragment key={f.id}>{renderFinding(f)}</React.Fragment>
          ))}
        </div>
      )}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
