import type { SmartDiffRole } from '@devdigest/shared';
import picomatch from 'picomatch';

// First matching rule wins; no match -> 'core'. Patterns without '/' match the basename (any depth).
export const SMART_DIFF_RULES = [
  ['boilerplate', ['*.lock', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', '**/dist/**', '**/build/**', '**/__snapshots__/**', '*.snap', '*.generated.*', '*.min.js']],
  ['tests', ['*.test.ts', '*.test.tsx', '*.spec.ts', '**/test/**', '**/tests/**', '**/__tests__/**', '**/e2e/**']],
  ['wiring', ['index.ts', 'index.js', '*.config.*', 'tsconfig*.json', '.eslintrc*', '.env*', 'docker-compose*.yml', '**/.github/**', '**/.claude/**']],
  ['docs', ['*.md', '**/docs/**', 'README*', 'CHANGELOG*', 'LICENSE']],
] as const;

// Compiled once. basename:true breaks mixed lists, so slash-free and slash patterns get separate matchers.
const compile = (patterns: string[], basename: boolean) =>
  patterns.length ? picomatch(patterns, { dot: true, basename }) : () => false;

const matchers = SMART_DIFF_RULES.map(([role, patterns]) => {
  const list = [...patterns] as string[];
  const byName = compile(list.filter((p) => !p.includes('/')), true);
  const byPath = compile(list.filter((p) => p.includes('/')), false);
  return [role, (path: string) => byName(path) || byPath(path)] as const;
});

export function classifyFile(path: string): SmartDiffRole {
  for (const [role, isMatch] of matchers) if (isMatch(path)) return role;
  return 'core';
}
