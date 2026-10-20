import type { createClient } from "@/lib/supabase/server";
import { median } from "@/lib/creators/match";
import { COMMITTED, type SampleStatus } from "@/lib/creators/samples";
import { creatorResult, type CreatorInput, type CreatorResult } from "@/lib/creators/economics";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type ResultRow = { creator_id: string; handle: string; result: CreatorResult };

/** Gathers costs, sales and activity per creator (through RLS) and works out their results. */
export async function loadResults(supabase: Supabase, orgId: string, creatorId?: string): Promise<{ rows: ResultRow[]; typicalPer1k: number | null; feeSet: boolean }> {
  const [creators, events, samples, payments, members, brand, products, sold] = await Promise.all([
    supabase.from("brand_creators").select("id, handle").eq("org_id", orgId).limit(5000),
    supabase.from("creator_pipeline_events").select("creator_id, stage").eq("org_id", orgId).limit(10000),
    supabase.from("sample_requests").select("creator_id, status, product_cost_usd, shipping_cost_usd").eq("org_id", orgId).limit(5000),
    supabase.from("creator_payments").select("creator_id, kind, amount_usd").eq("org_id", orgId).limit(10000),
    supabase.from("campaign_creators").select("creator_id, created_at, affiliate_campaigns(commission_pct)").eq("org_id", orgId).order("created_at", { ascending: false }).limit(5000),
    supabase.from("brand_profiles").select("shop_fee_pct").eq("org_id", orgId).maybeSingle(),
    supabase.from("products").select("id, unit_cost_cents").eq("org_id", orgId).limit(500),
    supabase.rpc("shop_videos_latest", { p_org: orgId, p_product: null }).limit(10000),
  ]);
  const videos = (sold.data ?? []) as { creator: string | null; views: number; gmv_usd: number; orders: number | null; product_id: string | null }[];
  const typical = median(videos.filter((v) => Number(v.views) > 0).map((v) => (Number(v.gmv_usd) / Number(v.views)) * 1000));
  const unitCost = new Map((products.data ?? []).map((p) => [p.id as string, p.unit_cost_cents === null ? null : Number(p.unit_cost_cents)]));
  const fee = brand.data?.shop_fee_pct === null || brand.data?.shop_fee_pct === undefined ? 0 : Number(brand.data.shop_fee_pct);
  const commissionOf = new Map<string, number | null>();
  for (const m of (members.data ?? []) as unknown as { creator_id: string; affiliate_campaigns: { commission_pct: number | null } | null }[])
    if (!commissionOf.has(m.creator_id)) commissionOf.set(m.creator_id, m.affiliate_campaigns?.commission_pct === null || m.affiliate_campaigns?.commission_pct === undefined ? null : Number(m.affiliate_campaigns.commission_pct));

  const stagesOf = new Map<string, Set<string>>();
  for (const e of events.data ?? []) stagesOf.set(e.creator_id, (stagesOf.get(e.creator_id) ?? new Set()).add(e.stage));
  const vidsOf = new Map<string, CreatorInput["videos"]>();
  for (const v of videos) {
    if (!v.creator) continue;
    const h = v.creator.replace(/^@/, "").toLowerCase();
    vidsOf.set(h, [...(vidsOf.get(h) ?? []), { views: Number(v.views), gmv: Number(v.gmv_usd), orders: v.orders === null ? null : Number(v.orders), product_id: v.product_id }]);
  }

  const rows: ResultRow[] = [];
  for (const c of (creators.data ?? []) as { id: string; handle: string }[]) {
    if (creatorId && c.id !== creatorId) continue;
    const st = stagesOf.get(c.id) ?? new Set<string>();
    const vids = vidsOf.get(c.handle.toLowerCase()) ?? [];
    const sm = (samples.data ?? []).filter((x) => x.creator_id === c.id && COMMITTED.includes(x.status as SampleStatus));
    const pay = (payments.data ?? []).filter((x) => x.creator_id === c.id);
    const active = st.size > 0 || vids.length > 0 || sm.length > 0 || pay.length > 0;
    if (!active && !creatorId) continue;
    const posted = st.has("posted") || st.has("measured") || vids.length > 0;
    rows.push({
      creator_id: c.id, handle: c.handle,
      result: creatorResult({
        handle: c.handle, videos: vids,
        samples: sm.map((x) => ({ product_cost: Number(x.product_cost_usd), shipping_cost: Number(x.shipping_cost_usd) })),
        payments: pay.map((x) => ({ kind: x.kind as CreatorInput["payments"][number]["kind"], amount: Number(x.amount_usd) })),
        commissionPct: commissionOf.get(c.id) ?? null, shopFeePct: fee, unitCostCents: unitCost,
        contacted: ["invited", "replied", "accepted", "sample_sent", "sample_delivered", "posted", "measured"].some((s) => st.has(s)),
        replied: ["replied", "accepted", "sample_sent", "sample_delivered", "posted", "measured"].some((s) => st.has(s)),
        accepted: ["accepted", "sample_sent", "sample_delivered", "posted", "measured"].some((s) => st.has(s)),
        posted, posts: Math.max(vids.length, posted ? 1 : 0), typicalPer1k: typical, incrementalityTested: false,
      }),
    });
  }
  return { rows, typicalPer1k: typical, feeSet: fee > 0 };
}
