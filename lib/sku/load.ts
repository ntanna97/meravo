// Loads everything the SKU ranking needs through the signed-in person's RLS. Shared by the SKU priority page and the
// "Write listings for my top 3" action, so the action re-computes the pilot itself instead of trusting the browser.
import type { createClient } from "@/lib/supabase/server";
import { productScore } from "@/lib/completeness";
import { pilot, rankSkus, type Ranked, type RankSales } from "@/lib/sku/rank";

type Client = Awaited<ReturnType<typeof createClient>>;
export type SkuUpload = { id: string; kind: string; status: string; file_name: string; saved_rows: number; period_start: string | null; period_end: string | null; error: string | null; created_at: string };

export async function loadRanking(supabase: Client, orgId: string) {
  const [{ data: products }, { data: brand }, { data: uploads }] = await Promise.all([
    supabase.from("products").select("id, name, category, price_cents, unit_cost_cents, size, ingredients, description, product_claims(status)").eq("org_id", orgId).order("created_at").limit(500),
    supabase.from("brand_profiles").select("shop_fee_pct").eq("org_id", orgId).maybeSingle(),
    supabase.from("commerce_uploads").select("id, kind, status, file_name, saved_rows, period_start, period_end, error, created_at")
      .eq("org_id", orgId).in("kind", ["amazon_sales", "dtc_sales"]).order("created_at", { ascending: false }).limit(20),
  ]);
  // Newest = the latest period, not the latest upload (uploading an older report afterwards mustn't flip the trend).
  const ups = [...((uploads ?? []) as SkuUpload[])].sort((a, b) =>
    String(b.period_end ?? "").localeCompare(String(a.period_end ?? "")) || b.created_at.localeCompare(a.created_at));
  // Newest completed upload per channel = rank 0 (what the ranking uses); the one before = rank 1 (for the trend only).
  const rankOf = new Map<string, number>();
  for (const kind of ["amazon_sales", "dtc_sales"]) ups.filter((u) => u.kind === kind && u.status === "completed").slice(0, 2).forEach((u, i) => rankOf.set(u.id, i));
  const ids = [...rankOf.keys()];
  const rows: (RankSales & { product_name: string })[] = [];
  for (let from = 0; ids.length; from += 1000) {
    const { data } = await supabase.from("channel_sku_sales").select("upload_id, product_id, product_name, channel, period_start, period_end, units, sales_usd, returns_units")
      .in("upload_id", ids).range(from, from + 999);
    for (const r of data ?? []) rows.push({
      product_id: r.product_id as string | null, product_name: r.product_name as string, channel: r.channel as "amazon" | "dtc",
      period_start: r.period_start as string, period_end: r.period_end as string, units: Number(r.units), sales: Number(r.sales_usd),
      returns: r.returns_units === null ? null : Number(r.returns_units), upload_rank: rankOf.get(r.upload_id as string) ?? 9,
    });
    if (!data || data.length < 1000) break;
  }

  type P = { id: string; name: string; category: string | null; price_cents: number | null; unit_cost_cents: number | null; size: string | null; ingredients: string | null; description: string | null; product_claims: { status: string }[] | null };
  const feePct = brand?.shop_fee_pct === null || brand?.shop_fee_pct === undefined ? null : Number(brand.shop_fee_pct);
  const ranked: Ranked[] = rankSkus(((products ?? []) as P[]).map((p) => {
    const verified = (p.product_claims ?? []).filter((c) => c.status === "verified").length;
    return { id: p.id, name: p.name, price_cents: p.price_cents, unit_cost_cents: p.unit_cost_cents, verified_claims: verified, facts_percent: productScore({ ...p, verified_claims: verified }).percent };
  }), rows, feePct);
  return { ranked, top: pilot(ranked), rows, uploads: ups, rankOf, feePct };
}

/** Newest listing draft per product (+ whether it was approved), for the pilot products. */
export async function loadListingState(supabase: Client, orgId: string, productIds: string[]) {
  if (!productIds.length) return [];
  const { data: drafts } = await supabase.from("listing_drafts").select("id, product_id, status, guard_status, created_at")
    .eq("org_id", orgId).in("product_id", productIds).order("created_at", { ascending: false }).limit(200);
  const draftIds = (drafts ?? []).map((d) => d.id as string);
  const { data: approvals } = draftIds.length
    ? await supabase.from("listing_approvals").select("draft_id").eq("org_id", orgId).in("draft_id", draftIds)
    : { data: [] as { draft_id: string }[] };
  const approved = new Set((approvals ?? []).map((a) => a.draft_id as string));
  return (drafts ?? []).map((d) => ({ product_id: d.product_id as string, id: d.id as string, status: d.status as string, guard_status: d.guard_status as string | null, approved: approved.has(d.id as string), created_at: d.created_at as string }));
}
