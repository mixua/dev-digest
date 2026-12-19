// Local option lists — value imports from @devdigest/shared break the Next build (client INSIGHTS).
import type { CiFailOn, CiPostAs, CiTrigger } from "@devdigest/shared";

export const STEP_KEYS = ["target", "preview", "configure", "install"] as const;
export const TRIGGERS: { value: CiTrigger; key: "opened" | "synchronize" | "reopened" }[] = [
  { value: "opened", key: "opened" },
  { value: "synchronize", key: "synchronize" },
  { value: "reopened", key: "reopened" },
];
export const DEFAULT_TRIGGERS: CiTrigger[] = ["opened", "synchronize"];
export const POST_AS: { value: CiPostAs; key: "githubReview" | "prComment" | "none" }[] = [
  { value: "github_review", key: "githubReview" },
  { value: "pr_comment", key: "prComment" },
  { value: "none", key: "none" },
];
export const FAIL_ON: CiFailOn[] = ["critical", "warning", "any", "never"];
export const KNOWN_ERRORS = [
  "github_not_configured",
  "github_workflow_scope_missing",
  "repo_not_found",
  "ci_provider_unsupported",
  "runner_bundle_missing",
  "workflow_insecure",
];
export const WORKFLOW_PREFIX = ".github/workflows/";

export const isGithubUrl = (u: string | null | undefined): u is string => !!u && u.startsWith("https://github.com/");

/** Decode a base64 zip and trigger a browser download. */
export function downloadZip(zip: { name: string; base64: string }) {
  const bytes = Uint8Array.from(atob(zip.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = zip.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
