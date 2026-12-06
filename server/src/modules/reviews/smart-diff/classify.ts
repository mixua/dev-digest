import picomatch from 'picomatch';
import type { SmartDiffRole } from '@devdigest/shared';
import { SMART_DIFF_RULES } from './constants.js';

// Compiled once. basename:true breaks mixed lists, so slash-free and slash patterns get separate matchers.
const compile = (patterns: string[], basename: boolean) =>
  patterns.length ? picomatch(patterns, { dot: true, basename }) : () => false;

const matchers = SMART_DIFF_RULES.map(([role, patterns]) => {
  const all = [...patterns] as string[];
  const byName = compile(all.filter((p) => !p.includes('/')), true);
  const byPath = compile(all.filter((p) => p.includes('/')), false);
  return [role, (path: string) => byName(path) || byPath(path)] as const;
});

export function classifyFile(path: string): SmartDiffRole {
  for (const [role, isMatch] of matchers) if (isMatch(path)) return role;
  return 'core';
}
