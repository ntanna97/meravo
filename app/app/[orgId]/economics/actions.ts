"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import type { importCommerce } from "@/src/trigger/import-commerce";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Record-and-enqueue: the kitchen saves the rows.
export async function startCommerceImport(orgId: string, uploadId: string): Promise<{ error?: string }> {
  if (!UUID.test(orgId) || !UUID.test(uploadId)) return { error: "Unknown upload." };
  const supabase = await createClient();
  const { data: up } = await supabase.from("commerce_uploads").select("id, status").eq("id", uploadId).eq("org_id", orgId).maybeSingle();
  if (!up) return { error: "Upload not found." };
  if (up.status !== "pending") return {};
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site (previews can't save uploads). Use meravo.vercel.app." };
  try {
    await tasks.trigger<typeof importCommerce>(
      "import-commerce",
      { uploadId, orgId },
      { concurrencyKey: orgId, idempotencyKey: `commerce-${uploadId}`, tags: [`org_${orgId}`] },
    );
    return {};
  } catch {
    return { error: "Couldn't hand the upload to the kitchen. Please try again." };
  }
}

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/[$,%\s]/g, "");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export async function saveCostSettings(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const fee = num(f.get("shop_fee_pct"));
  if (fee !== null && (Number.isNaN(fee) || fee < 0 || fee > 50)) return { error: "The TikTok Shop fee must be between 0% and 50%." };

  const costs: { id: string; cents: number | null }[] = [];
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("cost_")) continue;
    const id = k.slice(5);
    if (!UUID.test(id)) continue;
    const c = num(v);
    if (c !== null && (Number.isNaN(c) || c < 0 || c > 100000)) return { error: "Product costs must be dollar amounts like 4.20." };
    costs.push({ id, cents: c === null ? null : Math.round(c * 100) });
  }

  const supabase = await createClient();
  const { data: existing } = await supabase.from("brand_profiles").select("org_id").eq("org_id", orgId).maybeSingle();
  const { error: feeErr } = existing
    ? await supabase.from("brand_profiles").update({ shop_fee_pct: fee }).eq("org_id", orgId)
    : await supabase.from("brand_profiles").insert({ org_id: orgId, shop_fee_pct: fee });
  if (feeErr) return { error: "Couldn't save the fee. Please try again." };
  for (const c of costs) {
    const { error } = await supabase.from("products").update({ unit_cost_cents: c.cents }).eq("id", c.id).eq("org_id", orgId);
    if (error) return { error: "Couldn't save a product cost. Please try again." };
  }
  redirect(`/app/${orgId}/economics?saved=1`);
}
