import type { createClient } from "@/lib/supabase/server";
import type { Snap } from "@/lib/market/sales";
import type { MarketVideo } from "./video-link";
import type { LabelledVideo } from "@/lib/market/patterns";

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
    const { data } = await supabase.from("content_videos").select("id, url, caption, author_handle, views, posted_at").in("id", uniq.slice(i, i + 100));
    for (const v of (data ?? []) as MarketVideo[]) out.set(v.id, v);
  }
  return out;
}

/** Videos credited with units since a date, with views, length, creator size and shared labels (for "What sells"). */
export async function labelledVideosSince(supabase: Client, since: string): Promise<LabelledVideo[]> {
  const units = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from("market_video_credits").select("video_id, est_units").gte("jump_date", since).order("video_id").range(from, from + 999);
    for (const r of data ?? []) units.set(r.video_id as string, (units.get(r.video_id as string) ?? 0) + Number(r.est_units));
    if (!data || data.length < 1000) break;
  }
  const ids = [...units.keys()];
  const out: LabelledVideo[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const [{ data: vids }, { data: tags }] = await Promise.all([
      supabase.from("content_videos").select("id, views, duration_s, author_followers").in("id", chunk),
      supabase.from("content_video_tags").select("video_id, hook_type, format, demo_style, cta, creator_type, tone, claim_types, has_discount").in("video_id", chunk),
    ]);
    const tagOf = new Map((tags ?? []).map((t) => [t.video_id as string, t]));
    for (const v of vids ?? []) {
      const t = tagOf.get(v.id as string);
      out.push({
        video_id: v.id as string, units: units.get(v.id as string) ?? 0, views: v.views === null ? null : Number(v.views),
        duration_s: v.duration_s === null ? null : Number(v.duration_s), author_followers: v.author_followers === null ? null : Number(v.author_followers),
        tags: t ? { hook_type: t.hook_type, format: t.format, demo_style: t.demo_style, cta: t.cta, creator_type: t.creator_type, tone: t.tone, claim_types: (t.claim_types ?? []) as string[], has_discount: t.has_discount } : null,
      });
    }
  }
  return out;
}
