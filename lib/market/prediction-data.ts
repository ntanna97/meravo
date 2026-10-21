import type { createClient } from "@/lib/supabase/server";
import type { ShopVideo } from "./prediction";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Creator posts per idea (TikTok ids) and the brand's latest TikTok Shop videos, read through RLS. */
export async function predictionInputs(supabase: Client, orgId: string, hypothesisIds: string[], shop?: ShopVideo[]) {
  const postsOf = new Map<string, string[]>();
  if (hypothesisIds.length) {
    const { data } = await supabase.from("creator_posts").select("hypothesis_id, tiktok_id").eq("org_id", orgId).in("hypothesis_id", hypothesisIds).not("tiktok_id", "is", null);
    for (const p of data ?? []) postsOf.set(p.hypothesis_id as string, [...(postsOf.get(p.hypothesis_id as string) ?? []), p.tiktok_id as string]);
  }
  let videos = shop;
  if (!videos && postsOf.size) {
    const { data } = await supabase.rpc("shop_videos_latest", { p_org: orgId, p_product: null });
    videos = ((data ?? []) as { tiktok_id: string | null; views: number | string | null; gmv_usd: number | string | null }[])
      .map((v) => ({ tiktok_id: v.tiktok_id, views: Number(v.views ?? 0), gmv: Number(v.gmv_usd ?? 0) }));
  }
  return { postsOf, shop: videos ?? [] };
}
