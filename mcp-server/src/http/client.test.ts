import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { listConventions } from './client.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function stubJson(body: unknown): void {
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
}

test('listConventions unwraps { candidates, meta }', async () => {
  const candidate = { id: 'c1', rule: 'use .js imports' };
  stubJson({ candidates: [candidate], meta: { total: 1 } });
  assert.deepEqual(await listConventions('repo-1'), [candidate]);
});

test('listConventions returns [] when candidates is missing', async () => {
  stubJson({ meta: {} });
  assert.deepEqual(await listConventions('repo-1'), []);
});
