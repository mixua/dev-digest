import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { PrBrief, BriefMeta } from '@devdigest/shared';
import { z } from 'zod';

/** Stored shape in pr_brief.json — `stale` is computed on read, never stored. */
export const StoredBrief = z.object({ brief: PrBrief, meta: BriefMeta.omit({ stale: true }) });
export type StoredBrief = z.infer<typeof StoredBrief>;

export interface BriefStore {
  get(prId: string): Promise<StoredBrief | undefined>;
  upsert(prId: string, value: StoredBrief): Promise<void>;
}

/** pr_brief has no workspace column: callers must run the getPull guard first. */
export class BriefRepository implements BriefStore {
  constructor(private db: Db) {}

  async get(prId: string): Promise<StoredBrief | undefined> {
    const [row] = await this.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    if (!row) return undefined;
    const parsed = StoredBrief.safeParse(row.json);
    return parsed.success ? parsed.data : undefined; // unreadable/legacy row = no cache
  }

  async upsert(prId: string, value: StoredBrief): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: value })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: value } });
  }
}
