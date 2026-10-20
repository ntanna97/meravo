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
