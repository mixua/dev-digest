import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

describe('vendor/shared copies', () => {
  it('server and client brief.ts are identical', () => {
    expect(read('../src/vendor/shared/contracts/brief.ts')).toBe(
      read('../../client/src/vendor/shared/contracts/brief.ts'),
    );
  });
});
