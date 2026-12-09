import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const TEST_SIGNING_KEY = 'test-key-not-a-secret';

const sign = (body: string, key: string) => createHmac('sha256', key).update(body).digest('hex');

describe('webhook signature', () => {
  it('is stable for the same body and key', () => {
    expect(sign('{"a":1}', TEST_SIGNING_KEY)).toBe(sign('{"a":1}', TEST_SIGNING_KEY));
  });

  it('changes when the body changes', () => {
    expect(sign('{"a":1}', TEST_SIGNING_KEY)).not.toBe(sign('{"a":2}', TEST_SIGNING_KEY));
  });
});
