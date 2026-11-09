import type { createClient } from "@/lib/supabase/server";
import type { Snap } from "@/lib/market/sales";
import type { MarketVideo } from "./video-link";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Snapshots (date + sold total) for these products since a date, paged past the 1,000-row limit. */
export async function snapshotsFor(supabase: Client, productIds: string[], since: string): Promise<Map<string, Snap[]>> {
  const out = new Map<string, Snap[]>();
  for (let i = 0; i < productIds.length; i += 100) {
    const ids = productIds.slice(i, i + 100);
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from("market_snapshots").select("product_id, snapshot_date, sold_count")
        .in("product_id", ids).gte("snapshot_date", since).order("snapshot_date").range(from, from + 999);
      for (const r of data ?? []) out.set(r.product_id as string, [...(out.get(r.product_id as string) ?? []), { date: r.snapshot_date as string, sold: Number(r.sold_count) }]);
      if (!data || data.length < 1000) break;
    }
  }
  return out;
}

/** The public videos credited with sales (approved accounts can see them through the library lock). */
export async function videosFor(supabase: Client, ids: string[]): Promise<Map<string, MarketVideo>> {
  const out = new Map<string, MarketVideo>();
  const uniq = [...new Set(ids)];
  for (let i = 0; i < uniq.length; i += 100) {
    const { data } = await supabase.from("content_videos").select("id, url, caption, author_handle, views, posted_at, cover_url").in("id", uniq.slice(i, i + 100));
    for (const v of (data ?? []) as MarketVideo[]) out.set(v.id, v);
  }
  return out;
}

export { labelledVideosSince } from "@/lib/market/client-data";
