// Kitchen: one place that lists accounts and pulls reports for any platform, then saves the rows as
// synced Skills feeds (skill_datasets, source 'sync', one row per feed × platform).
import { withOrg } from "../db/worker";
import { FEEDS } from "../skills/feeds.ts";
import type { Row } from "../skills/types.ts";
import type { Account, ProviderId } from "./providers.ts";

export type PullResult = { feeds: Record<string, Row[]>; notes: string[] };

export async function listAccounts(orgId: string, id: ProviderId): Promise<{ accounts: Account[]; notes: string[]; missing?: string[] }> {
  if (id === "google") return (await import("./fetch-google")).googleAccounts(orgId);
  if (id === "meta") return (await import("./fetch-meta")).metaAccounts(orgId);
  if (id === "linkedin") return (await import("./fetch-linkedin")).linkedinAccounts(orgId);
  return (await import("./fetch-reddit")).redditAccounts(orgId);
}

export async function pull(orgId: string, id: ProviderId, selected: string[]): Promise<PullResult> {
  if (id === "google") return (await import("./fetch-google")).pullGoogle(orgId, selected);
  if (id === "meta") return (await import("./fetch-meta")).pullMeta(orgId, selected);
  if (id === "linkedin") return (await import("./fetch-linkedin")).pullLinkedIn(orgId, selected);
  return (await import("./fetch-reddit")).pullReddit(orgId, selected);
}

const LONG = new Set(FEEDS.flatMap((f) => f.columns.filter((c) => c.long).map((c) => `${f.id}.${c.key}`)));

/** Keeps only the feed's columns, trims text like uploads do, caps at 20,000 rows. */
export function shapeRows(feedId: string, rows: Row[]): Row[] {
  const feed = FEEDS.find((f) => f.id === feedId);
  if (!feed) return [];
  return rows.slice(0, 20_000).map((r) => Object.fromEntries(feed.columns.map((c) => {
    const v = r[c.key];
    if (c.type === "num") return [c.key, typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0];
    return [c.key, String(v ?? "").slice(0, LONG.has(`${feedId}.${c.key}`) ? 20_000 : 300)];
  })));
}

/** Saves each pulled feed as a synced dataset for this platform, then drops older synced copies. */
export async function saveFeeds(orgId: string, id: ProviderId, result: PullResult): Promise<{ saved: number; rows: number }> {
  let saved = 0, rows = 0;
  await withOrg(orgId, async (tx) => {
    for (const [feed, raw] of Object.entries(result.feeds)) {
      const shaped = shapeRows(feed, raw);
      if (!FEEDS.some((f) => f.id === feed)) continue;
      await tx`insert into public.skill_datasets (org_id, feed, source, provider, file_name, row_count, rows)
        values (${orgId}, ${feed}, 'sync', ${id}, ${null}, ${shaped.length}, ${tx.json(shaped as never)})`;
      saved++;
      rows += shaped.length;
    }
    await tx`select private.prune_skill_syncs(${orgId}::uuid)`;
  });
  return { saved, rows };
}
