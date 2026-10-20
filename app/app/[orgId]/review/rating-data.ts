import type { SupabaseClient } from "@supabase/supabase-js";
import type { Rating } from "@/lib/review/ratings";

export type FeedVideo = { tiktok_id: string; caption: string | null; creator: string | null };

/** Everything the feed and the scores page need, read through the signed-in person's own access (RLS). */
export async function loadRatingData(supabase: SupabaseClient, orgId: string) {
  const [{ data: items }, { data: shop }, { data: ratings }, { data: reviewers }, { data: { user } }] = await Promise.all([
    supabase.from("content_collection_items").select("content_videos(external_id, caption, author_handle, is_slideshow)").eq("org_id", orgId).limit(2000),
    supabase.rpc("shop_videos_latest", { p_org: orgId, p_product: null }),
    supabase.from("content_ratings").select("rater_id, kind, tiktok_id, other_tiktok_id, would_sell, hook, flags, winner, seq").eq("org_id", orgId).order("seq").limit(20000),
    supabase.from("org_reviewers").select("user_id, display_name, credential, active").eq("org_id", orgId),
    supabase.auth.getUser(),
  ]);

  const videos = new Map<string, FeedVideo>();
  type Item = { content_videos: { external_id: string; caption: string | null; author_handle: string | null; is_slideshow: boolean | null } | null };
  for (const i of (items ?? []) as unknown as Item[]) {
    const v = i.content_videos;
    if (v && !v.is_slideshow && /^\d{15,22}$/.test(v.external_id)) videos.set(v.external_id, { tiktok_id: v.external_id, caption: v.caption, creator: v.author_handle });
  }
  const salesPer1k = new Map<string, number>();
  type Shop = { tiktok_id: string | null; caption: string | null; creator: string | null; views: number; gmv_usd: number };
  for (const s of (shop ?? []) as Shop[]) {
    if (!s.tiktok_id) continue;
    if (!videos.has(s.tiktok_id)) videos.set(s.tiktok_id, { tiktok_id: s.tiktok_id, caption: s.caption, creator: s.creator });
    if (Number(s.views) > 0) salesPer1k.set(s.tiktok_id, (Number(s.gmv_usd) / Number(s.views)) * 1000);
  }
  const names = new Map<string, string>();
  for (const r of (reviewers ?? []) as { user_id: string; display_name: string; credential: string }[]) names.set(r.user_id, r.display_name);
  return {
    videos,
    salesPer1k,
    ratings: ((ratings ?? []) as Rating[]).map((r) => ({ ...r, seq: Number(r.seq) })),
    names,
    me: user?.id ?? null,
    reviewers: (reviewers ?? []) as { user_id: string; display_name: string; credential: string; active: boolean }[],
  };
}
