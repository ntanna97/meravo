import type { createClient } from "@/lib/supabase/server";
import type { LabelledVideo } from "./patterns";
import { marketPatterns } from "./patterns";
import { brandEvidence, marketEvidence, SCORE_DIMS, type Evidence } from "./score";

type Client = Awaited<ReturnType<typeof createClient>>;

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

const daysAgo = (n: number) => new Date(Date.parse(new Date().toISOString()) - n * 86_400_000).toISOString().slice(0, 10);

/** Evidence for "Will this sell?": the brand's own sales by label, plus (skincare only) the public market patterns. */
export async function scoreEvidence(supabase: Client, orgId: string, skincare: boolean): Promise<{ brand: Evidence[]; market: Evidence[] }> {
  const [rows, market] = await Promise.all([
    Promise.all(SCORE_DIMS.map((d) => supabase.rpc("sales_patterns", { p_org: orgId, p_dimension: d, p_product: null }))),
    skincare ? labelledVideosSince(supabase, daysAgo(90)) : Promise.resolve([] as LabelledVideo[]),
  ]);
  const brand = SCORE_DIMS.flatMap((d, i) => brandEvidence(d, (rows[i].data ?? []) as { value: string; videos: number; views: number; lift: number | null }[]));
  return { brand, market: market.length ? marketEvidence(marketPatterns(market).patterns) : [] };
}
