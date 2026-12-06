import { describe, expect, it } from 'vitest';
import { classifyFile } from '../src/modules/reviews/smart-diff/classify.js';

const cases: Array<[string, string]> = [
  // contested
  ['src/__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['.claude/skills/security/SKILL.md', 'wiring'],
  ['e2e/README.md', 'tests'],
  // boilerplate
  ['pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/app.js', 'boilerplate'],
  ['build/out.js', 'boilerplate'],
  ['foo.min.js', 'boilerplate'],
  ['api.generated.ts', 'boilerplate'],
  ['a/b/x.snap', 'boilerplate'],
  // tests
  ['client/src/foo.test.tsx', 'tests'],
  ['server/test/a.it.test.ts', 'tests'],
  ['server/src/a.spec.ts', 'tests'],
  ['server/test/helper.ts', 'tests'],
  ['pkg/tests/helper.ts', 'tests'],
  ['src/__tests__/helper.ts', 'tests'],
  ['e2e/flows/a.ts', 'tests'],
  // wiring
  ['server/src/index.ts', 'wiring'],
  ['index.js', 'wiring'],
  ['vite.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['server/tsconfig.build.json', 'wiring'],
  ['.eslintrc.json', 'wiring'],
  ['.env', 'wiring'],
  ['apps/web/.env.local', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  // docs
  ['README.md', 'docs'],
  ['docs/arch.md', 'docs'],
  ['server/docs/a.md', 'docs'],
  ['CHANGELOG', 'docs'],
  ['LICENSE', 'docs'],
  ['notes/x.md', 'docs'],
  // depth
  ['client/pnpm-lock.yaml', 'boilerplate'],
  ['server/dist/x.js', 'boilerplate'],
  // core
  ['server/src/modules/x/service.ts', 'core'],
  ['server/src/modules/foo/service.ts', 'core'],
];

describe('classifyFile', () => {
  it.each(cases)('%s -> %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });
});
