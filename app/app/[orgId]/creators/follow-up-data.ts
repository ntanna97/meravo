import type { createClient } from "@/lib/supabase/server";
import { median } from "@/lib/creators/match";
import { suggestFollowUp, type Suggestion } from "@/lib/creators/followups";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type FollowUpRow = {
  creator_id: string; product_id: string; campaign_id: string | null; handle: string; product: string; suggestion: Suggestion | null;
  drafts: { id: string; kind: string; trigger_key: string; status: string; message: string | null; guard_status: string | null;
    guard_findings: { level: string; message: string }[]; dismissed_at: string | null; error: string | null; created_at: string }[];
};

/** Gathers the facts (through RLS) and asks lib/creators/followups.ts which follow-up, if any, fits each creator × product. */
export async function loadFollowUps(supabase: Supabase, orgId: string, creatorId?: string): Promise<FollowUpRow[]> {
  const [ev, msgs, samples, sampleEv, rels, drafts, creators, products, members, sold] = await Promise.all([
    supabase.from("creator_pipeline_events").select("creator_id, product_id, stage, created_at").eq("org_id", orgId).limit(5000),
    supabase.from("creator_messages").select("creator_id, product_id, direction, kind, sent_at").eq("org_id", orgId).limit(5000),
    supabase.from("sample_requests").select("id, creator_id, product_id").eq("org_id", orgId).limit(3000),
    supabase.from("sample_events").select("sample_id, status, created_at").eq("org_id", orgId).limit(10000),
    supabase.from("creator_relationships").select("creator_id, status").eq("org_id", orgId).limit(5000),
    supabase.from("follow_up_drafts").select("id, creator_id, product_id, kind, trigger_key, status, message, guard_status, guard_findings, dismissed_at, error, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(2000),
    (creatorId ? supabase.from("brand_creators").select("id, handle").eq("org_id", orgId).eq("id", creatorId) : supabase.from("brand_creators").select("id, handle").eq("org_id", orgId)).limit(5000),
    supabase.from("products").select("id, name").eq("org_id", orgId).limit(500),
    supabase.from("campaign_creators").select("campaign_id, creator_id, affiliate_campaigns(product_id, status)").eq("org_id", orgId).limit(5000),
    supabase.rpc("shop_videos_latest", { p_org: orgId, p_product: null }).limit(5000),
  ]);
  const handle = new Map(((creators.data ?? []) as { id: string; handle: string }[]).map((c) => [c.id, c.handle]));
  const product = new Map((products.data ?? []).map((p) => [p.id as string, p.name as string]));
  const dnc = new Set((rels.data ?? []).filter((r) => r.status === "do_not_contact").map((r) => r.creator_id as string));
  const sampleOf = new Map((samples.data ?? []).map((s) => [s.id as string, `${s.creator_id}|${s.product_id}`]));
  const campaignOf = new Map<string, string>();
  for (const m of (members.data ?? []) as unknown as { campaign_id: string; creator_id: string; affiliate_campaigns: { product_id: string; status: string } | null }[])
    if (m.affiliate_campaigns) campaignOf.set(`${m.creator_id}|${m.affiliate_campaigns.product_id}`, m.campaign_id);

  // Sales strength by creator handle vs the brand's typical video.
  const sales = (sold.data ?? []) as { creator: string | null; views: number; gmv_usd: number }[];
  const per1k = sales.filter((s) => Number(s.views) > 0).map((s) => (Number(s.gmv_usd) / Number(s.views)) * 1000);
  const typical = median(per1k);
  const byHandle = new Map<string, { v: number; g: number }>();
  for (const s of sales) if (s.creator) {
    const h = s.creator.replace(/^@/, "").toLowerCase();
    const cur = byHandle.get(h) ?? { v: 0, g: 0 };
    byHandle.set(h, { v: cur.v + Number(s.views), g: cur.g + Number(s.gmv_usd) });
  }

  const pairs = new Set<string>();
  for (const e of ev.data ?? []) pairs.add(`${e.creator_id}|${e.product_id}`);
  for (const k of sampleOf.values()) pairs.add(k);
  const now = new Date().toISOString();
  const out: FollowUpRow[] = [];
  for (const k of pairs) {
    const [cid, pid] = k.split("|");
    if (creatorId && cid !== creatorId) continue;
    const h = handle.get(cid);
    if (!h) continue;
    const s = byHandle.get(h.toLowerCase());
    const pairDrafts = (drafts.data ?? []).filter((d) => d.creator_id === cid && d.product_id === pid);
    const suggestion = suggestFollowUp({
      now, creator_id: cid, product_id: pid, doNotContact: dnc.has(cid),
      messages: (msgs.data ?? []).filter((m) => m.creator_id === cid && m.product_id === pid) as { direction: "out" | "in"; kind: string; sent_at: string }[],
      events: (ev.data ?? []).filter((e) => e.creator_id === cid && e.product_id === pid),
      sampleEvents: (sampleEv.data ?? []).filter((e) => sampleOf.get(e.sample_id) === k),
      salesRatio: s && s.v > 0 && typical ? ((s.g / s.v) * 1000) / typical : null,
      drafted: new Set(pairDrafts.map((d) => d.trigger_key as string)),
    });
    out.push({ creator_id: cid, product_id: pid, campaign_id: campaignOf.get(k) ?? null, handle: h, product: product.get(pid) ?? "product", suggestion, drafts: pairDrafts as FollowUpRow["drafts"] });
  }
  return out;
}
