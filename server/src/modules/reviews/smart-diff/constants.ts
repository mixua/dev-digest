// First matching rule wins; no match -> 'core'. Patterns without '/' match the basename (any depth).
export const SMART_DIFF_RULES = [
  ['boilerplate', ['*.lock', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', '**/dist/**', '**/build/**', '**/__snapshots__/**', '*.snap', '*.generated.*', '*.min.js']],
  ['tests', ['*.test.ts', '*.test.tsx', '*.spec.ts', '**/test/**', '**/tests/**', '**/__tests__/**', '**/e2e/**']],
  ['wiring', ['index.ts', 'index.js', '*.config.*', 'tsconfig*.json', '.eslintrc*', '.env*', 'docker-compose*.yml', '**/.github/**', '**/.claude/**']],
  ['docs', ['*.md', '**/docs/**', 'README*', 'CHANGELOG*', 'LICENSE']],
] as const;

export const SMART_DIFF_ROLE_ORDER = ['core', 'tests', 'wiring', 'docs', 'boilerplate'] as const;
