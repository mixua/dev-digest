/* CreateSkillModal — write a skill from scratch, then POST /skills (source 'manual'). */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, SelectInput, TextInput, Textarea, Toggle } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { useCreateSkill } from "@/lib/hooks/skills";
import { useToast } from "@/lib/toast";

const SLUG = /^[a-z0-9-]+$/;
const TYPES: SkillType[] = ["rubric", "convention", "security", "custom"];

export function CreateSkillModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("skills.create");
  const router = useRouter();
  const toast = useToast();
  const create = useCreateSkill();

  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [type, setType] = React.useState<SkillType>("custom");
  const [enabled, setEnabled] = React.useState(false);
  const [body, setBody] = React.useState("");

  const nameValid = SLUG.test(name);
  const canCreate = nameValid && !!description.trim() && !!body.trim() && !create.isPending;

  const submit = () =>
    create.mutate(
      { name, description, type, source: "manual", body, enabled },
      {
        onSuccess: (skill) => {
          toast.success(t("created", { name: skill.name }));
          onClose();
          router.push(`/skills/${skill.id}?tab=config`);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <Modal
      width={680}
      title={t("title")}
      subtitle={t("subtitle")}
      onClose={onClose}
      footer={
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button kind="secondary" onClick={onClose}>{t("cancel")}</Button>
          <Button kind="primary" onClick={submit} disabled={!canCreate}>
            {create.isPending ? t("creating") : t("create")}
          </Button>
        </div>
      }
    >
      <div style={{ padding: "18px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
        <FormField
          label={t("name")}
          required
          hint={!name || nameValid ? t("nameHint") : <span style={{ color: "var(--crit)" }}>{t("nameInvalid")}</span>}
        >
          <TextInput value={name} onChange={setName} mono />
        </FormField>
        <FormField label={t("description")} required hint={t("descriptionHint")}>
          <TextInput value={description} onChange={setDescription} />
        </FormField>
        <FormField label={t("type")}>
          <SelectInput
            value={type}
            onChange={(v) => setType(v as SkillType)}
            options={TYPES.map((v) => ({ value: v, label: t(`types.${v}`) }))}
            mono={false}
          />
        </FormField>
        <FormField label={t("enabled")}>
          <Toggle on={enabled} onChange={setEnabled} size={16} />
        </FormField>
        <FormField
          label={
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {t("body")}
              <span style={{ fontSize: 11, color: "var(--text-muted)", marginLeft: "auto" }}>
                {t("tokens", { count: Math.round(body.length / 4) })}
              </span>
            </span>
          }
          required
        >
          <Textarea value={body} onChange={setBody} rows={14} mono />
        </FormField>
      </div>
    </Modal>
  );
}
