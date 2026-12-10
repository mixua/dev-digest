import { createHash } from 'node:crypto';
import type { UnifiedDiff } from '@devdigest/shared';
import { groundFindings, sliceDiff } from '@devdigest/reviewer-core';

export const MAX_FRAGMENT_CHARS = 60_000;

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

export const promptHash = (text: string): string => sha(text);
export const skillHash = (body: string): string => sha(body);

/** Deterministic over the set: sorted by id, `id:updatedAtISO` per case. */
export function datasetVersion(cases: { id: string; updatedAt: Date }[]): string {
  return sha(
    [...cases]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((c) => `${c.id}:${c.updatedAt.toISOString()}`)
      .join('\n'),
  );
}

export interface ConfigSnapshot {
  version: number;
  promptHash: string;
  systemPrompt: string;
  provider: string;
  model: string;
  strategy: string;
  skills: { name: string; hash: string }[];
}

export function buildConfigSnapshot(
  agent: { version: number; systemPrompt: string; provider: string; model: string; strategy: string },
  enabledSkills: { name: string; body: string }[],
): ConfigSnapshot {
  return {
    version: agent.version,
    promptHash: promptHash(agent.systemPrompt),
    systemPrompt: agent.systemPrompt,
    provider: agent.provider,
    model: agent.model,
    strategy: agent.strategy,
    skills: enabledSkills.map((s) => ({ name: s.name, hash: skillHash(s.body) })),
  };
}

export type FragmentError = 'diff_unavailable' | 'fragment_too_large';

/** Single-file diff text; throws Error(message = reason). Never truncates. */
export function extractFragment(diff: UnifiedDiff, file: string): { text: string } {
  const f = diff.files.find((x) => x.path === file);
  if (!f || f.hunks.length === 0) throw new Error('diff_unavailable' satisfies FragmentError);
  const text = sliceDiff(diff, file);
  if (text.length > MAX_FRAGMENT_CHARS) throw new Error('fragment_too_large' satisfies FragmentError);
  return { text };
}

export function rangeInFragment(
  fragmentDiff: UnifiedDiff,
  file: string,
  start: number,
  end: number,
): 'ok' | 'invalid_range' {
  if (start < 1 || end < start) return 'invalid_range';
  const probe = {
    id: 'range-probe', severity: 'info', category: 'other', title: '', file,
    start_line: start, end_line: end, rationale: '', confidence: 1,
  };
  // ponytail: cast — probe only needs the fields grounding reads
  const { kept } = groundFindings([probe] as never, fragmentDiff);
  return kept.length > 0 ? 'ok' : 'invalid_range';
}

export type ManualDiffError = 'invalid_diff' | 'fragment_too_large';

/** Exactly one file with a new-side hunk line; throws Error(message = reason). Never truncates. */
export function parseManualDiff(
  text: string,
  parse: (t: string) => UnifiedDiff,
): { diff: UnifiedDiff; file: string } {
  if (text.length > MAX_FRAGMENT_CHARS) throw new Error('fragment_too_large' satisfies ManualDiffError);
  const diff = parse(text);
  const f = diff.files[0];
  if (diff.files.length !== 1 || !f || !f.hunks.some((h) => h.newLineNumbers.length > 0))
    throw new Error('invalid_diff' satisfies ManualDiffError);
  return { diff, file: f.path };
}

export const BASELINE_SYSTEM_PROMPT =
  'You are a careful senior code reviewer. Review the diff and report only distinct, high-value ' +
  'findings (bugs, security issues, correctness and maintainability problems) that you can defend, ' +
  'each citing an exact file and line range that appears in the diff. Zero findings is a valid result.';

export interface EvalSkillConfigSnapshot {
  baseline_prompt_hash: string;
  baseline_prompt: string;
  provider: string;
  model: string;
  skill: { name: string; version: number; content_hash: string; body: string };
}

export function buildSkillConfigSnapshot(
  skill: { name: string; version: number; body: string },
  featureModel: { provider: string; model: string },
): EvalSkillConfigSnapshot {
  return {
    baseline_prompt_hash: promptHash(BASELINE_SYSTEM_PROMPT),
    baseline_prompt: BASELINE_SYSTEM_PROMPT,
    provider: featureModel.provider,
    model: featureModel.model,
    skill: { name: skill.name, version: skill.version, content_hash: skillHash(skill.body), body: skill.body },
  };
}

export const defaultCaseName =(category: string, file: string, start: number): string =>
  `${category}: ${file}:${start}`;
