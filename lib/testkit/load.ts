import type { createClient } from "@/lib/supabase/server";
import { adSpendCsv, adsTestCsv, amazonSalesCsv, ordersCsv, seedOf, shopifyOrdersCsv, shopVideosCsv, type KitFile, type KitVideo } from "./kit";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Builds one test-kit file for a brand from its own data (read through RLS). Null = nothing to build from yet. */
export async function buildKitFile(supabase: Client, orgId: string, file: KitFile): Promise<{ text: string } | { error: string }> {
  const today = Date.parse(new Date().toISOString());
  const seed = seedOf(orgId);
  const { data: products } = await supabase.from("products").select("name, price_cents").eq("org_id", orgId).order("created_at").limit(50);
  const prods = (products ?? []).map((p) => ({ name: p.name as string, price_cents: p.price_cents as number | null }));
  if (file === "shop-videos") {
    const { data: items } = await supabase.from("content_collection_items")
      .select("content_videos(external_id, author_handle, caption, posted_at, views, content_video_tags(hook_type))").eq("org_id", orgId).limit(400);
    const one = <T,>(x: T | T[] | null | undefined) => (Array.isArray(x) ? x[0] : x) ?? null;
    const videos: KitVideo[] = ((items ?? []) as unknown as { content_videos: (Omit<KitVideo, "hook_type"> & { content_video_tags: unknown }) | null }[])
      .map((i) => i.content_videos).filter((v): v is NonNullable<typeof v> => !!v)
      .map((v) => ({ ...v, views: v.views === null ? null : Number(v.views), hook_type: (one(v.content_video_tags as { hook_type: string | null }[]) as { hook_type: string | null } | null)?.hook_type ?? null }));
    if (!videos.length) return { error: "Collect some public videos in the Content library first: the test file uses their real video IDs." };
    const { data: posts } = await supabase.from("creator_posts").select("tiktok_id").eq("org_id", orgId).not("tiktok_id", "is", null);
    return { text: shopVideosCsv(videos, prods, (posts ?? []).map((p) => p.tiktok_id as string), seed, today) };
  }
  if (file === "orders") {
    if (!prods.length) return { error: "Add at least one product first: orders are matched to your products by name." };
    return { text: ordersCsv(prods, 60, seed, today) };
  }
  if (file === "ad-spend") return { text: adSpendCsv(60, seed, today) };
  if (file === "amazon-sales" || file === "dtc-sales") {
    if (!prods.length) return { error: "Add at least one product first: sales are matched to your products by name." };
    return { text: file === "amazon-sales" ? amazonSalesCsv(prods, seed) : shopifyOrdersCsv(prods, 90, seed, today) };
  }
  const { data: exps } = await supabase.from("experiments").select("code, start_date, days, status").eq("org_id", orgId).in("status", ["approved", "running", "completed"]).order("created_at", { ascending: false }).limit(1);
  const e = exps?.[0];
  if (!e) return { error: "Approve a test plan first (Tests): the report uses its MRV code." };
  return { text: adsTestCsv({ code: e.code as string, start_date: e.start_date as string | null, days: e.days as number | null }, seed, today) };
}
