/* ConfirmDialog — shared confirm modal (replaces window.confirm). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("common.actions");
  const footerRef = React.useRef<HTMLDivElement>(null);

  // Focus the safe button (Cancel) for destructive actions, else Confirm.
  React.useEffect(() => {
    footerRef.current?.querySelectorAll("button")[danger ? 0 : 1]?.focus();
  }, [danger]);

  return (
    <div onClick={(e) => e.stopPropagation()}>
    <Modal
      width={440}
      title={title}
      onClose={onCancel}
      footer={
        <div ref={footerRef} style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button kind="secondary" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button kind={danger ? "danger" : "primary"} onClick={onConfirm}>
            {confirmLabel ?? t("confirm")}
          </Button>
        </div>
      }
    >
      <div style={{ padding: "18px 24px", fontSize: 13, color: "var(--text-secondary)", whiteSpace: "pre-line" }}>
        {body}
      </div>
    </Modal>
    </div>
  );
}
