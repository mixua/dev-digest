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

export const defaultCaseName = (category: string, file: string, start: number): string =>
  `${category}: ${file}:${start}`;
