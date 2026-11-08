// Which saved data each Skills feed uses (pure, unit-tested). See pickStates.

/** "meravo" = built from data the brand already gave Meravo elsewhere (TikTok exports, Brand memory). */
export type FeedSource = "sample" | "upload" | "sync" | "meravo";
export type FeedState = {
  feed: string;
  source: FeedSource;
  fileName: string | null;
  rows: number;
  at: string | null;
  /** For synced feeds: which platforms the rows came from (a shared feed combines every connected platform). */
  providers: string[];
};
export type Stored = FeedState & { id: string | null; ids: string[] };

const PROVIDER_NAMES: Record<string, string> = { google: "Google", meta: "Meta", linkedin: "LinkedIn", reddit: "Reddit", tiktok: "TikTok", brand: "Brand memory" };
export const providerNames = (p: string[]) => p.map((x) => PROVIDER_NAMES[x] ?? x).join(" + ");
/** True when a feed runs on the brand's own data (an upload or a connected platform), not the sample. */
export const isReal = (s: FeedState) => s.source !== "sample";

export type DbRow = { id: string; feed: string; source: FeedSource; provider: string | null; file_name: string | null; row_count: number; created_at: string };

/**
 * Which data each feed uses, from newest to oldest saved rows:
 * - newest is an upload → that file; newest is "use the sample" → the sample;
 * - newest is a platform sync → the newest sync from EACH platform saved since the last upload/sample choice,
 *   combined (e.g. "Results by device" = Google rows + Meta rows).
 * Feeds never touched = sample.
 */
export function pickStates(rows: DbRow[]): Map<string, Stored> {
  const byFeed = new Map<string, DbRow[]>();
  for (const r of rows) byFeed.set(r.feed, [...(byFeed.get(r.feed) ?? []), r]);
  const out = new Map<string, Stored>();
  for (const [feed, list] of byFeed) {
    const sorted = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const top = sorted[0];
    if (top.source !== "sync") {
      out.set(feed, { id: top.id, ids: [top.id], feed, source: top.source, fileName: top.file_name, rows: top.row_count, at: top.created_at, providers: [] });
      continue;
    }
    const picked: DbRow[] = [];
    for (const r of sorted) {
      if (r.source !== "sync") break;
      if (r.provider && !picked.some((p) => p.provider === r.provider)) picked.push(r);
    }
    out.set(feed, {
      id: top.id, ids: picked.map((p) => p.id), feed, source: "sync", fileName: null,
      rows: picked.reduce((a, p) => a + p.row_count, 0), at: top.created_at, providers: picked.map((p) => p.provider!).sort(),
    });
  }
  return out;
}

/** Feeds Meravo can build from what the brand already uploaded or typed in (see derived.ts). */
export const DERIVED_FEEDS = ["channel_daily", "store_daily", "brand_inputs"] as const;

/**
 * Adds those built feeds to the saved choices:
 * - a feed the brand never touched uses Meravo's own data instead of the sample (an explicit "use the sample" stays);
 * - "Spend and results by channel" from an upload or a connection also gets the TikTok Ads line.
 */
export function applyDerived(states: Map<string, Stored>, derived: Record<string, { rows: number; from: string }>): Map<string, Stored> {
  const out = new Map(states);
  for (const [feed, d] of Object.entries(derived)) {
    if (!d.rows) continue;
    const st = out.get(feed);
    if (!st) out.set(feed, { id: null, ids: [], feed, source: "meravo", fileName: null, rows: d.rows, at: null, providers: [d.from] });
    else if (feed === "channel_daily" && (st.source === "sync" || st.source === "upload") && !st.providers.includes(d.from))
      out.set(feed, { ...st, rows: st.rows + d.rows, providers: [...st.providers, d.from] });
  }
  return out;
}
