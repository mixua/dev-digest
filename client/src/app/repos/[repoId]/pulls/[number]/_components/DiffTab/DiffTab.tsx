"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffGroupLabels } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, useSmartDiff, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import type { PrFile, FindingRecord } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";

interface DiffTabProps {
  prId: string | null;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
}

export function DiffTab({ prId, files, canComment }: DiffTabProps) {
  const t = useTranslations("prReview");
  // Deep-link: ?file=<path>&line=<n> (survives reload since it lives in the URL).
  const search = useSearchParams();
  const focusFile = search.get("file") ?? undefined;
  const lineNo = Number(search.get("line"));
  const focusLine = Number.isInteger(lineNo) && lineNo >= 1 ? lineNo : undefined;
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  const smart = useSmartDiff(prId);
  const { data: reviews } = usePrReviews(prId);
  const action = useFindingAction();
  // Comments start hidden so the diff is clean by default — toggle to reveal.
  const [showComments, setShowComments] = React.useState(false);
  const [mode, setMode] = React.useState<"smart" | "original">("smart");

  const groups = smart.data?.groups;
  const showGroups = mode === "smart" && !!groups && groups.length > 0;

  // Only findings the smart-diff endpoint reports (latest per agent, non-dismissed).
  const findingsByPath = React.useMemo(() => {
    const ids = new Set(groups?.flatMap((g) => g.files.flatMap((f) => f.finding_ids)) ?? []);
    const out: Record<string, FindingRecord[]> = {};
    for (const r of reviews ?? []) {
      for (const f of r.findings) {
        if (ids.has(f.id)) (out[f.file] ??= []).push(f);
      }
    }
    return out;
  }, [groups, reviews]);
  const findingCount = Object.values(findingsByPath).reduce((n, l) => n + l.length, 0);
  const commentCount = comments?.length ?? 0;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const groupLabels: DiffGroupLabels = {
    label: (role) => t(`smartDiff.${role}Label`),
    hint: (role) => t(`smartDiff.${role}Hint`),
    filesCount: (count) => t("smartDiff.filesCount", { count }),
  };

  const add = files.reduce((n, f) => n + (f.additions ?? 0), 0);
  const del = files.reduce((n, f) => n + (f.deletions ?? 0), 0);
  const total = commentCount + findingCount;

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
            <span className="mono tnum" style={{ fontSize: 12, color: "var(--text-muted)" }}>
              {t("smartDiff.summary", { files: files.length, add, del })}
            </span>
            <Button
              kind={mode === "smart" ? "primary" : "secondary"}
              size="sm"
              aria-pressed={mode === "smart"}
              onClick={() => setMode("smart")}
            >
              {t("smartDiff.smartOrder")}
            </Button>
            <Button
              kind={mode === "original" ? "primary" : "secondary"}
              size="sm"
              aria-pressed={mode === "original"}
              onClick={() => setMode("original")}
            >
              {t("smartDiff.originalOrder")}
            </Button>
            {total > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments")} ({total})
              </Button>
            )}
          </span>
        }
      >
        {t("smartDiff.reviewerOrdered").toUpperCase()}
      </SectionLabel>
      <DiffViewer
        files={files}
        commenting={commenting}
        groups={showGroups ? groups : undefined}
        groupLabels={groupLabels}
        focusFile={focusFile}
        focusLine={focusLine}
        findingsByPath={findingsByPath}
        findingsDotLabel={t("smartDiff.findingsDot")}
        findingsOutsideTitle={t("smartDiff.findingsOutsidePatch")}
        renderFinding={(f) => (
          <FindingCard
            f={f}
            defaultExpanded
            pending={action.isPending && action.variables?.findingId === f.id}
            onAction={(a, reply) =>
              prId && action.mutate({ findingId: f.id, action: a, reply, prId })
            }
          />
        )}
      />
    </section>
  );
}
