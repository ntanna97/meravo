"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ["prospect", "active", "paused", "do_not_contact"] as const;

/** Reads an optional number field; returns undefined when invalid. */
function num(f: FormData, key: string, max: number): number | null | undefined {
  const raw = String(f.get(key) ?? "").replace(/[$,%\s]/g, "");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > max) return undefined;
  return Math.round(n * 100) / 100;
}

function terms(f: FormData): { error: string } | Record<string, number | null> {
  const out = {
    commission_pct: num(f, "commission_pct", 80),
    max_commission_pct: num(f, "max_commission_pct", 80),
    flat_fee_usd: num(f, "flat_fee_usd", 1_000_000),
    max_flat_fee_usd: num(f, "max_flat_fee_usd", 1_000_000),
    sample_cap: num(f, "sample_cap", 10_000),
    sample_budget_usd: num(f, "sample_budget_usd", 10_000_000),
  };
  if (Object.values(out).some((v) => v === undefined)) return { error: "Check the numbers: commission up to 80%, and no negative amounts." };
  const o = out as Record<string, number | null>;
  if (o.sample_cap !== null) o.sample_cap = Math.round(o.sample_cap);
  if (o.commission_pct !== null && o.max_commission_pct !== null && o.max_commission_pct < o.commission_pct)
    return { error: "The most you'd go to can't be lower than the commission you offer." };
  if (o.flat_fee_usd !== null && o.max_flat_fee_usd !== null && o.max_flat_fee_usd < o.flat_fee_usd)
    return { error: "The highest fee can't be lower than the fee you offer." };
  return o;
}

export async function createCampaign(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const productId = String(f.get("product_id") ?? "");
  const ideaId = String(f.get("hypothesis_id") ?? "");
  const name = String(f.get("name") ?? "").trim().slice(0, 120);
  if (!UUID.test(productId)) return { error: "Pick a product." };
  if (!name) return { error: "Give the campaign a name." };
  const t = terms(f);
  if ("error" in t) return { error: t.error as string };
  const supabase = await createClient();
  const { data, error } = await supabase.from("affiliate_campaigns").insert({
    org_id: orgId, product_id: productId, hypothesis_id: UUID.test(ideaId) ? ideaId : null, name,
    objective: String(f.get("objective") ?? "").trim().slice(0, 1000) || null, ...t,
  }).select("id").single();
  if (error || !data) return { error: "Couldn't create the campaign. Please try again." };
  redirect(`/app/${orgId}/creators/campaigns/${data.id}`);
}

export async function updateCampaign(orgId: string, campaignId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(campaignId)) return { error: "Unknown campaign." };
  const name = String(f.get("name") ?? "").trim().slice(0, 120);
  const status = String(f.get("status") ?? "active");
  if (!name) return { error: "Give the campaign a name." };
  if (!["active", "paused", "ended"].includes(status)) return { error: "Pick a status." };
  const t = terms(f);
  if ("error" in t) return { error: t.error as string };
  const supabase = await createClient();
  const { error } = await supabase.from("affiliate_campaigns").update({
    name, status, objective: String(f.get("objective") ?? "").trim().slice(0, 1000) || null, ...t,
  }).eq("id", campaignId).eq("org_id", orgId);
  if (error) return { error: "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/creators/campaigns/${campaignId}?saved=1`);
}

/** Adds creators to a campaign. Do-not-contact creators are refused by the database. */
export async function addToCampaign(orgId: string, back: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const campaignId = String(f.get("campaign_id") ?? "");
  const ids = f.getAll("creator_id").map(String).filter((x) => UUID.test(x));
  if (!UUID.test(orgId) || !UUID.test(campaignId)) return { error: "Pick a campaign." };
  if (!ids.length) return { error: "Pick at least one creator." };
  if (!back.startsWith(`/app/${orgId}/creators`)) return { error: "Unknown page." };
  const supabase = await createClient();
  const refused: string[] = [];
  for (const creatorId of ids.slice(0, 100)) {
    const { error } = await supabase.from("campaign_creators").insert({ org_id: orgId, campaign_id: campaignId, creator_id: creatorId });
    if (error && error.code !== "23505") refused.push(error.code === "23514" ? "on your do-not-contact list" : "couldn't be added");
  }
  if (refused.length === ids.length) return { error: `Not added: ${refused[0]}.` };
  redirect(`${back}${back.includes("?") ? "&" : "?"}added=${ids.length - refused.length}`);
}

export async function updateRelationship(orgId: string, creatorId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(creatorId)) return { error: "Unknown creator." };
  const status = String(f.get("status") ?? "");
  if (!(STATUSES as readonly string[]).includes(status)) return { error: "Pick a status." };
  const dncReason = String(f.get("dnc_reason") ?? "").trim().slice(0, 500) || null;
  const supabase = await createClient();
  const { error } = await supabase.from("creator_relationships").update({
    status,
    preferences: String(f.get("preferences") ?? "").trim().slice(0, 2000) || null,
    restrictions: String(f.get("restrictions") ?? "").trim().slice(0, 2000) || null,
    dnc_reason: status === "do_not_contact" ? dncReason : null,
  }).eq("org_id", orgId).eq("creator_id", creatorId);
  if (error) return { error: error.code === "42501" ? "Only a brand owner can take someone off the do-not-contact list." : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/creators/people/${creatorId}?saved=1`);
}
