import type { SupabaseClient } from "@supabase/supabase-js";
import { feedById, normalize } from "./feeds";
import { sampleData } from "./sample";
import type { Data } from "./registry";

import { applyDerived, DERIVED_FEEDS, pickStates, type DbRow, type Stored } from "./pick.ts";
import { brandInputs, shopStoreDaily, tiktokChannelDaily, withTikTok, type AdSpendRow } from "./derived.ts";
import type { Row } from "./types.ts";
export { isReal, providerNames, type FeedSource, type FeedState } from "./pick.ts";

/**
 * Skills reports built from what the brand already gave Meravo (TikTok Ads spend, TikTok Shop orders, Brand memory,
 * products, verified claims, competitors), read through the brand's own RLS. Only the feeds asked for are built.
 */
export async function meravoFeeds(supabase: SupabaseClient, org: { id: string; name: string; is_demo?: boolean | null }, feeds: readonly string[] = DERIVED_FEEDS): Promise<Record<string, { rows: Row[]; from: string }>> {
  const want = new Set(feeds.filter((f) => (DERIVED_FEEDS as readonly string[]).includes(f)));
  const out: Record<string, { rows: Row[]; from: string }> = {};
  // The demo brand keeps the full sample account (five channels, a year of history) so every skill has something to show.
  if (!want.size || org.is_demo) return out;
  const today = new Date();
  const from = new Date(today); from.setUTCDate(from.getUTCDate() - 425);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const jobs: Promise<void>[] = [];
  if (want.has("channel_daily")) jobs.push((async () => {
    const { data } = await supabase.from("ad_spend_daily").select("day, campaign, spend_usd, impressions, clicks, conversions, gmv_usd, commerce_uploads(created_at)")
      .eq("org_id", org.id).gte("day", iso(from)).limit(20_000);
    const rows = (data ?? []).map((r) => {
      const u = (r as { commerce_uploads?: { created_at?: string } | { created_at?: string }[] | null }).commerce_uploads;
      return { ...r, uploaded_at: (Array.isArray(u) ? u[0]?.created_at : u?.created_at) ?? "" } as AdSpendRow;
    });
    out.channel_daily = { rows: tiktokChannelDaily(rows), from: "tiktok" };
  })());
  if (want.has("store_daily")) jobs.push((async () => {
    const { data } = await supabase.rpc("economics_daily", { p_org: org.id, p_from: iso(from), p_to: iso(today) });
    out.store_daily = { rows: shopStoreDaily((data ?? []) as { day: string; orders: number; net_sales: number }[]), from: "tiktok" };
  })());
  if (want.has("brand_inputs")) jobs.push((async () => {
    const [{ data: profile }, { data: products }, { data: claims }, { data: comps }] = await Promise.all([
      supabase.from("brand_profiles").select("positioning, target_audience, tone_of_voice, notes").eq("org_id", org.id).maybeSingle(),
      supabase.from("products").select("id, name, category, price_cents, ingredients, description").eq("org_id", org.id).order("created_at").limit(50),
      supabase.from("product_claims").select("product_id, claim_text").eq("org_id", org.id).eq("status", "verified").limit(100),
      supabase.from("brand_competitors").select("name, handle").eq("org_id", org.id).eq("active", true).limit(20),
    ]);
    const names = new Map((products ?? []).map((p) => [p.id as string, p.name as string]));
    out.brand_inputs = { rows: brandInputs({
      brand: org.name, profile: profile ?? null, products: products ?? [], competitors: comps ?? [],
      verifiedClaims: (claims ?? []).map((c) => ({ product: names.get(c.product_id as string) ?? "", claim_text: c.claim_text as string })),
    }), from: "brand" };
  })());
  await Promise.all(jobs);
  return out;
}

/** Saved choices plus the feeds Meravo builds itself (what the data page and the skills both show). */
export async function feedStatesWithMeravo(supabase: SupabaseClient, org: { id: string; name: string; is_demo?: boolean | null }) {
  const [states, derived] = await Promise.all([feedStates(supabase, org.id), meravoFeeds(supabase, org)]);
  return applyDerived(states, Object.fromEntries(Object.entries(derived).map(([k, v]) => [k, { rows: v.rows.length, from: v.from }])));
}

/** Newest choice per feed for this brand (no row data). */
export async function feedStates(supabase: SupabaseClient, orgId: string): Promise<Map<string, Stored>> {
  let res = await supabase
    .from("skill_datasets")
    .select("id, feed, source, provider, file_name, row_count, created_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(1000);
  // Before the ad-connections migration the provider column doesn't exist yet: read without it.
  if (res.error && /42703|PGRST204/.test(res.error.code ?? "")) {
    res = await supabase.from("skill_datasets").select("id, feed, source, file_name, row_count, created_at").eq("org_id", orgId)
      .order("created_at", { ascending: false }).limit(1000) as typeof res;
  }
  // Before the skill_datasets migration is applied the table doesn't exist: run everything on the sample.
  if (res.error && !/PGRST205|42P01/.test(res.error.code ?? "")) throw new Error("Could not load data feeds");
  return pickStates(((res.data ?? []) as DbRow[]).map((r) => ({ ...r, provider: r.provider ?? null })));
}

export const stateOf = (states: Map<string, Stored>, feed: string): Stored =>
  states.get(feed) ?? { id: null, ids: [], feed, source: "sample", fileName: null, rows: 0, at: null, providers: [] };

/** The data a skill runs on: the brand's upload or synced platform reports per feed, else the synthetic sample. */
export async function loadSkillData(supabase: SupabaseClient, org: { id: string; name: string; is_demo?: boolean | null }, feeds: string[]) {
  const [saved, derived] = await Promise.all([feedStates(supabase, org.id), meravoFeeds(supabase, org, feeds)]);
  const states = applyDerived(saved, Object.fromEntries(Object.entries(derived).map(([k, v]) => [k, { rows: v.rows.length, from: v.from }])));
  const sample = sampleData(org.id, org.name);
  const data: Data = {};
  const used: Stored[] = [];
  const real = feeds.map((f) => stateOf(states, f)).filter((s) => s.source === "upload" || s.source === "sync");
  const rowsById = new Map<string, Record<string, unknown>[]>();
  const ids = real.flatMap((s) => s.ids);
  if (ids.length) {
    const { data: rows, error } = await supabase.from("skill_datasets").select("id, rows").in("id", ids);
    if (error) throw new Error("Could not load your data");
    for (const r of rows ?? []) rowsById.set(r.id, r.rows as Record<string, unknown>[]);
  }
  for (const f of feeds) {
    const st = stateOf(states, f);
    const def = feedById(f);
    const mine = st.source === "meravo" ? (derived[f]?.rows ?? []) : st.source === "sample" ? null : st.ids.flatMap((id) => rowsById.get(id) ?? []);
    // Stored rows are keyed by our column keys already; normalize again to coerce types defensively.
    let rows = mine && def ? normalize({ ...def, columns: def.columns.map((c) => ({ ...c, label: c.key, aliases: [] })) }, mine) : (sample[f] ?? []);
    if (f === "channel_daily" && (st.source === "upload" || st.source === "sync") && derived.channel_daily) rows = withTikTok(rows, derived.channel_daily.rows);
    data[f] = rows;
    used.push(st);
  }
  return { data, used };
}
