"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v === "" ? null : v;
};

function parsePriceCents(raw: string | null): number | null | "bad" {
  if (raw === null) return null;
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return "bad";
  return Math.round(parseFloat(cleaned) * 100);
}

export async function addProduct(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const name = text(f, "name");
  if (!name) return { error: "Give the product a name." };
  const price = parsePriceCents(text(f, "price"));
  if (price === "bad") return { error: "Price should look like 28 or 28.50." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .insert({
      org_id: orgId,
      name,
      category: text(f, "category"),
      price_cents: price,
      size: text(f, "size"),
      ingredients: text(f, "ingredients"),
      description: text(f, "description"),
    })
    .select("id")
    .single();
  if (error || !data) return { error: "Couldn't save the product. Please try again." };
  redirect(`/app/${orgId}/products/${data.id}`);
}

export async function addClaim(
  orgId: string,
  productId: string,
  _p: ActionResult,
  f: FormData,
): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(productId)) return { error: "Unknown product." };
  const claim = text(f, "claim_text");
  if (!claim) return { error: "Write the claim first." };
  const url = text(f, "source_url");
  if (url && !/^https?:\/\//i.test(url)) return { error: "Source link should start with https://" };

  const supabase = await createClient();
  const { error } = await supabase.from("product_claims").insert({
    org_id: orgId,
    product_id: productId,
    claim_text: claim,
    source_type: text(f, "source_type") ?? "brand_supplied",
    source_url: url,
    source_note: text(f, "source_note"),
  });
  if (error) return { error: "Couldn't save the claim. Please try again." };
  redirect(`/app/${orgId}/products/${productId}`);
}

export async function setClaimStatus(
  orgId: string,
  productId: string,
  claimId: string,
  status: "verified" | "rejected" | "unverified",
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _p: ActionResult,
): Promise<ActionResult> {
  if (![orgId, productId, claimId].every((v) => UUID.test(v))) return { error: "Unknown claim." };
  const supabase = await createClient();
  const { error } = await supabase.from("product_claims").update({ status }).eq("id", claimId);
  if (error) {
    return error.code === "23514"
      ? { error: "Add a source (link or note) before verifying this claim." }
      : { error: "Couldn't update the claim. Please try again." };
  }
  redirect(`/app/${orgId}/products/${productId}`);
}
