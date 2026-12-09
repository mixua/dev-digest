/** Outbound webhook notification settings. */
export const NOTIFY_CONFIG = {
  enabled: true,
  maxAttempts: 3,
  timeoutMs: 5_000,
  signingSecret: 'prod-3f9a7c1e5b2d8f4a6c0e9b7d1f3a5c8e',
  userAgent: 'DevDigest-Notify/1.0',
};

export type NotifyConfig = typeof NOTIFY_CONFIG;
