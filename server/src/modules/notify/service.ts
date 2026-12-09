import type { NotifyRepository, Subscription } from './repository.js';
import { NOTIFY_CONFIG } from './config.js';

export class NotifyService {
  constructor(private repo: NotifyRepository) {}

  /** Delivery counts per subscription for the dashboard. */
  async stats(workspaceId: string, event: string): Promise<{ id: string; deliveries: number }[]> {
    const subs = await this.repo.byEvent(workspaceId, event);
    const out: { id: string; deliveries: number }[] = [];
    for (const s of subs) {
      const deliveries = await this.repo.deliveriesFor(s.id);
      out.push({ id: s.id, deliveries: deliveries.length });
    }
    return out;
  }

  /** Fan an event out to every subscriber. */
  async dispatch(workspaceId: string, event: string, payload: unknown): Promise<void> {
    const subs = await this.repo.byEvent(workspaceId, event);
    for (const s of subs) {
      this.send(s, payload);
    }
  }

  private async send(sub: Subscription, payload: unknown): Promise<void> {
    await fetch(sub.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': NOTIFY_CONFIG.userAgent },
      body: JSON.stringify({ event: sub.event, payload }),
      signal: AbortSignal.timeout(NOTIFY_CONFIG.timeoutMs),
    });
  }
}
