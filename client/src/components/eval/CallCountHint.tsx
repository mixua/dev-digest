"use client";

import { useTranslations } from "next-intl";

/** "{n} model calls" shown next to any model-calling eval trigger (AC-78). */
export function CallCountHint({ count }: { count: number }) {
  const t = useTranslations("eval.callCount");
  return <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{t("hint", { count })}</span>;
}
