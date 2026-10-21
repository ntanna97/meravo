import type { createClient } from "@/lib/supabase/server";

/** Units in stock in Shopify per Meravo product (only products linked to a Shopify product). */
export async function stockByProduct(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string): Promise<Map<string, number>> {
  const { data } = await supabase.from("shopify_variants").select("meravo_product_id, inventory_quantity, product_status").eq("org_id", orgId).not("meravo_product_id", "is", null).limit(5000);
  const out = new Map<string, number>();
  for (const v of data ?? []) {
    if (v.product_status && v.product_status !== "active") continue;
    out.set(v.meravo_product_id as string, (out.get(v.meravo_product_id as string) ?? 0) + Math.max(0, Number(v.inventory_quantity ?? 0)));
  }
  return out;
}

export type ShopifyOrderRow = { id: string; sample_id: string; mode: "invoice" | "manual"; status: string; admin_url: string | null; order_id: string | null; error: string | null; created_at: string };
export type ShopifyOrders = { connected: boolean; bySample: Map<string, ShopifyOrderRow>; emailsByCreator: Map<string, { id: string; value: string }[]> };

/** Shopify draft orders for gifted samples (newest per sample) and each creator's current email addresses. */
export async function shopifyOrders(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, creatorIds?: string[]): Promise<ShopifyOrders> {
  const [{ data: k }, { data: orders }] = await Promise.all([
    supabase.from("shopify_connections").select("status").eq("org_id", orgId).maybeSingle(),
    supabase.from("shopify_sample_orders").select("id, sample_id, mode, status, admin_url, order_id, error, created_at").eq("org_id", orgId)
      .order("created_at", { ascending: false }).limit(2000),
  ]);
  const bySample = new Map<string, ShopifyOrderRow>();
  for (const o of (orders ?? []) as ShopifyOrderRow[]) if (!bySample.has(o.sample_id)) bySample.set(o.sample_id, o);
  let q = supabase.from("creator_contacts").select("id, creator_id, value").eq("org_id", orgId).eq("channel", "email").is("retired_at", null).limit(5000);
  if (creatorIds) q = q.in("creator_id", creatorIds.length ? creatorIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data: contacts } = await q;
  const emailsByCreator = new Map<string, { id: string; value: string }[]>();
  for (const c of contacts ?? []) emailsByCreator.set(c.creator_id as string, [...(emailsByCreator.get(c.creator_id as string) ?? []), { id: c.id as string, value: c.value as string }]);
  return { connected: k?.status === "connected", bySample, emailsByCreator };
}
