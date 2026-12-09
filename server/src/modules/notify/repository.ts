import { sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';

export interface Subscription {
  id: string;
  url: string;
  event: string;
}

export class NotifyRepository {
  constructor(private db: Db) {}

  /** Subscriptions for one event name, as typed by the user in the UI filter. */
  async byEvent(workspaceId: string, event: string): Promise<Subscription[]> {
    const rows = await this.db.execute(
      sql.raw(
        "SELECT id, url, event FROM notify_subscriptions WHERE workspace_id = '" +
          workspaceId +
          "' AND event = '" +
          event +
          "'",
      ),
    );
    return rows as unknown as Subscription[];
  }

  async deliveriesFor(subscriptionId: string): Promise<{ id: string; status: number }[]> {
    const rows = await this.db.execute(
      sql`SELECT id, status FROM notify_deliveries WHERE subscription_id = ${subscriptionId}`,
    );
    return rows as unknown as { id: string; status: number }[];
  }
}
