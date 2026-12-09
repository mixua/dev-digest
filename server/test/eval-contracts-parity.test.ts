import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EvalMetrics, UpdateEvalCaseBody } from '@devdigest/shared';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const pair = (file: string) => ({
  server: read(`../src/vendor/shared/contracts/${file}`),
  client: read(`../../client/src/vendor/shared/contracts/${file}`),
});

/** Text of `export const <name> = ... ;` up to the first line-ending `;` at column 0 end. */
const block = (src: string, name: string): string | null => {
  const m = new RegExp(`^export const ${name} = [\\s\\S]*?;\\n(?=\\n|$|export |/\\*\\*)`, 'm').exec(src);
  return m ? m[0] : null;
};

const SOURCES: Record<string, string[]> = {
  'knowledge.ts': ['EvalPerTrace', 'EvalRun', 'EvalOwnerKind', 'EvalCase'],
  'eval-ci.ts': ['EvalCaseInput', 'EvalRunRecord', 'EvalRunResult', 'EvalTrendPoint', 'EvalDashboard'],
  'review-api.ts': ['FindingRecord'],
};

describe('eval contract parity (server vs client copies)', () => {
  const suite = pair('eval-suite.ts');

  it('eval-suite.ts is byte-identical', () => {
    expect(suite.client).toBe(suite.server);
  });

  const suiteNames = [...suite.server.matchAll(/^export const (\w+) =/gm)].map((m) => m[1]!);
  const all: Array<[string, string]> = [
    ...Object.entries(SOURCES).flatMap(([f, ns]) => ns.map((n): [string, string] => [f, n])),
    ...suiteNames.map((n): [string, string] => ['eval-suite.ts', n]),
  ];

  it('enumerates the eval-suite schemas', () => {
    expect(suiteNames.length).toBeGreaterThan(15);
  });

  it.each(all)('%s › %s matches in both copies', (file, name) => {
    const { server, client } = pair(file);
    const s = block(server, name);
    const c = block(client, name);
    expect(s, `${name} missing in server ${file}`).not.toBeNull();
    expect(c, `${name} missing in client ${file}`).not.toBeNull();
    expect(c).toBe(s);
  });

  it('FindingRecord carries eval_case_id', () => {
    expect(block(pair('review-api.ts').server, 'FindingRecord')).toContain('eval_case_id');
  });

  it('EvalMetrics accepts null ratios and rejects out-of-range', () => {
    const ok = { recall: null, precision: 0.5, citation_accuracy: null, invalid_citations: 0, unlabeled: 0 };
    expect(EvalMetrics.safeParse(ok).success).toBe(true);
    expect(EvalMetrics.safeParse({ ...ok, recall: 1.2 }).success).toBe(false);
  });

  it('UpdateEvalCaseBody strips read-only fields', () => {
    const r = UpdateEvalCaseBody.parse({ name: 'x', input_diff: 'evil', status: 'confirmed' });
    expect(r).toEqual({ name: 'x', status: 'confirmed' });
    expect(UpdateEvalCaseBody.safeParse({ status: 'draft' }).success).toBe(false);
  });
});
