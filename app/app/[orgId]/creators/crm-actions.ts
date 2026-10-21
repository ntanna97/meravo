"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { tasks } from "@trigger.dev/sdk";
import type { draftOutreach } from "@/src/trigger/draft-outreach";
import type { triageReply } from "@/src/trigger/triage-reply";
import type { sendEmail } from "@/src/trigger/send-email";
import { CONTACT_CHANNELS, normaliseContact } from "@/lib/email/email";
import type { writeFollowUp } from "@/src/trigger/write-follow-up";
import type { checkShopifySampleOrder, createShopifySampleOrder } from "@/src/trigger/shopify-orders";
import { KINDS, type FollowUpKind } from "@/lib/creators/followups";
import { guardOutreach } from "@/lib/creators/outreach";
import type { ClaimIn } from "@/lib/content/hypotheses";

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

// ---------------------------------------------------------------------------
// Outreach writer (step 32)
// ---------------------------------------------------------------------------

const CHANNELS = ["tiktok_im", "creator_marketplace", "email", "instagram", "other"] as const;
const conv = (orgId: string, creatorId: string) => `/app/${orgId}/creators/people/${creatorId}?tab=conversation`;

/** Asks the kitchen to write a personal invitation for this creator in this campaign. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestInvitation(orgId: string, campaignId: string, creatorId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (![orgId, campaignId, creatorId].every((x) => UUID.test(x))) return { error: "Unknown creator." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("outreach_drafts").insert({ org_id: orgId, campaign_id: campaignId, creator_id: creatorId }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "An invitation is already being written." };
    if (error?.code === "P0D01") return { error: "This is the demo brand, so the AI writer is switched off." };
    if (error?.code === "23514") return { error: error.message };
    return { error: "Couldn't start. Please try again." };
  }
  try {
    await tasks.trigger<typeof draftOutreach>("draft-outreach", { draftId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `outreach-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(conv(orgId, creatorId));
}

/** Approves the (possibly edited) invitation. The offer is checked against the campaign's limits again. */
export async function approveInvitation(orgId: string, campaignId: string, creatorId: string, draftId: string | null, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (![orgId, campaignId, creatorId].every((x) => UUID.test(x)) || (draftId !== null && !UUID.test(draftId))) return { error: "Unknown creator." };
  const message = String(f.get("message") ?? "").trim();
  const brief = String(f.get("brief") ?? "").trim() || "See the message.";
  if (!message || message.length > 4000) return { error: "Write a message (up to 4,000 characters)." };
  if (brief.length > 8000) return { error: "The brief is too long." };
  const supabase = await createClient();
  const { data: camp } = await supabase.from("affiliate_campaigns")
    .select("product_id, hypothesis_id, commission_pct, max_commission_pct, flat_fee_usd, max_flat_fee_usd").eq("id", campaignId).eq("org_id", orgId).maybeSingle();
  if (!camp) return { error: "Unknown campaign." };
  const [{ data: claims }, { data: brand }, { data: draft }] = await Promise.all([
    supabase.from("product_claims").select("id, claim_text, status, source_type").eq("product_id", camp.product_id),
    supabase.from("brand_profiles").select("banned_phrases").eq("org_id", orgId).maybeSingle(),
    draftId ? supabase.from("outreach_drafts").select("message, guard_status").eq("id", draftId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const unchanged = !!draft?.message && draft.message.trim() === message;
  if (unchanged && draft?.guard_status === "blocked") return { error: "This draft didn't pass the safety check. Edit it, or write a new one." };
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  const g = guardOutreach(message, {
    terms: { commission_pct: num(camp.commission_pct), max_commission_pct: num(camp.max_commission_pct), flat_fee_usd: num(camp.flat_fee_usd), max_flat_fee_usd: num(camp.max_flat_fee_usd) },
    claims: ((claims ?? []) as Omit<ClaimIn, "has_source">[]).map((c) => ({ ...c, has_source: true })), banned: brand?.banned_phrases ?? [],
  });
  const block = g.findings.find((x) => x.level === "block");
  if (block) return { error: `Not approved: ${block.message}` };
  const { error } = await supabase.from("creator_outreach_approvals").insert({
    org_id: orgId, creator_id: creatorId, product_id: camp.product_id, hypothesis_id: camp.hypothesis_id, campaign_id: campaignId,
    draft_id: unchanged ? draftId : null, message, brief,
  });
  if (error) return { error: "Couldn't save the approval. Please try again." };
  redirect(`${conv(orgId, creatorId)}&approved=1`);
}

/** Records that the brand sent the approved message (itself, outside Meravo). */
export async function recordSent(orgId: string, creatorId: string, approvalId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (![orgId, creatorId, approvalId].every((x) => UUID.test(x))) return { error: "Unknown message." };
  const channel = String(f.get("channel") ?? "");
  const kind = String(f.get("kind") ?? "invitation");
  if (!(CHANNELS as readonly string[]).includes(channel)) return { error: "Pick where you sent it." };
  if (!["invitation", "follow_up", "reply"].includes(kind)) return { error: "Pick what kind of message it was." };
  const supabase = await createClient();
  const { data: appr } = await supabase.from("creator_outreach_approvals").select("product_id, campaign_id, message").eq("id", approvalId).eq("org_id", orgId).maybeSingle();
  if (!appr) return { error: "Unknown approval." };
  const { error } = await supabase.from("creator_messages").insert({
    org_id: orgId, creator_id: creatorId, product_id: appr.product_id, campaign_id: appr.campaign_id, approval_id: approvalId,
    direction: "out", kind, channel, body: appr.message, status: "sent",
  });
  if (error) return { error: error.code === "23514" ? error.message : "Couldn't record it. Please try again." };
  redirect(`${conv(orgId, creatorId)}&sent=1`);
}

// ---------------------------------------------------------------------------
// Creator inbox (step 33)
// ---------------------------------------------------------------------------
async function startTriage(supabase: Awaited<ReturnType<typeof createClient>>, orgId: string, messageId: string): Promise<string | null> {
  if (!process.env.TRIGGER_SECRET_KEY) return "Reply saved. Suggestions need the kitchen, which previews can't reach: use meravo.vercel.app.";
  const { data, error } = await supabase.from("reply_suggestions").insert({ org_id: orgId, message_id: messageId }).select("id").single();
  if (error || !data) {
    if (error?.code === "P0D01") return "Reply saved. Suggestions are switched off for the demo brand.";
    if (error?.code === "23505") return "A suggestion is already being written.";
    return "Reply saved, but the suggestion couldn't start. Try \"Suggest again\".";
  }
  try {
    await tasks.trigger<typeof triageReply>("triage-reply", { suggestionId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `reply-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return "Reply saved, but the kitchen couldn't be reached. Try \"Suggest again\".";
  }
  return null;
}

/** Saves a creator's reply (pasted by the brand) and asks for a sorted, suggested answer. */
export async function addReply(orgId: string, creatorId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(creatorId)) return { error: "Unknown creator." };
  const productId = String(f.get("product_id") ?? "");
  const channel = String(f.get("channel") ?? "");
  const body = String(f.get("body") ?? "").trim();
  if (!UUID.test(productId)) return { error: "Pick which product this is about." };
  if (!(CHANNELS as readonly string[]).includes(channel)) return { error: "Pick where they replied." };
  if (!body || body.length > 4000) return { error: "Paste their reply (up to 4,000 characters)." };
  const supabase = await createClient();
  const { data: camp } = await supabase.from("campaign_creators").select("campaign_id, affiliate_campaigns!inner(product_id, created_at)")
    .eq("creator_id", creatorId).eq("affiliate_campaigns.product_id", productId).limit(1).maybeSingle();
  const { data, error } = await supabase.from("creator_messages").insert({
    org_id: orgId, creator_id: creatorId, product_id: productId, campaign_id: camp?.campaign_id ?? null,
    direction: "in", kind: "reply", channel, body, status: "received",
  }).select("id").single();
  if (error || !data) return { error: "Couldn't save the reply. Please try again." };
  const problem = await startTriage(supabase, orgId, data.id);
  if (problem) return { error: problem };
  redirect(conv(orgId, creatorId));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function suggestAgain(orgId: string, creatorId: string, messageId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (![orgId, creatorId, messageId].every((x) => UUID.test(x))) return { error: "Unknown reply." };
  const supabase = await createClient();
  const problem = await startTriage(supabase, orgId, messageId);
  if (problem) return { error: problem };
  redirect(conv(orgId, creatorId));
}

/** Approves the (edited) answer to a reply. Money is checked against the campaign's limits. */
export async function approveReply(orgId: string, creatorId: string, suggestionId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (![orgId, creatorId, suggestionId].every((x) => UUID.test(x))) return { error: "Unknown reply." };
  const message = String(f.get("message") ?? "").trim();
  if (!message || message.length > 4000) return { error: "Write the answer (up to 4,000 characters)." };
  const supabase = await createClient();
  const { data: s } = await supabase.from("reply_suggestions").select("product_id, campaign_id, intent").eq("id", suggestionId).eq("org_id", orgId).maybeSingle();
  if (!s?.product_id) return { error: "Unknown reply." };
  if (s.intent === "opt_out") return { error: "They asked not to be contacted, so there's nothing to send." };
  const { data: camp } = s.campaign_id
    ? await supabase.from("affiliate_campaigns").select("hypothesis_id, commission_pct, max_commission_pct, flat_fee_usd, max_flat_fee_usd").eq("id", s.campaign_id).maybeSingle()
    : { data: null };
  const [{ data: claims }, { data: brand }] = await Promise.all([
    supabase.from("product_claims").select("id, claim_text, status, source_type").eq("product_id", s.product_id),
    supabase.from("brand_profiles").select("banned_phrases").eq("org_id", orgId).maybeSingle(),
  ]);
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  const g = guardOutreach(message, {
    terms: { commission_pct: num(camp?.commission_pct), max_commission_pct: num(camp?.max_commission_pct), flat_fee_usd: num(camp?.flat_fee_usd), max_flat_fee_usd: num(camp?.max_flat_fee_usd) },
    claims: ((claims ?? []) as Omit<ClaimIn, "has_source">[]).map((c) => ({ ...c, has_source: true })), banned: brand?.banned_phrases ?? [],
  });
  const block = g.findings.find((x) => x.level === "block");
  if (block) return { error: `Not approved: ${block.message}` };
  const { error } = await supabase.from("creator_outreach_approvals").insert({
    org_id: orgId, creator_id: creatorId, product_id: s.product_id, hypothesis_id: camp?.hypothesis_id ?? null, campaign_id: s.campaign_id,
    message, brief: "Reply in an ongoing conversation.",
  });
  if (error) return { error: "Couldn't save the approval. Please try again." };
  redirect(`${conv(orgId, creatorId)}&approved=1`);
}

/** Saves something the creator said about themselves to their record (a person confirms it first). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function savePreference(orgId: string, creatorId: string, suggestionId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (![orgId, creatorId, suggestionId].every((x) => UUID.test(x))) return { error: "Unknown reply." };
  const supabase = await createClient();
  const [{ data: s }, { data: rel }] = await Promise.all([
    supabase.from("reply_suggestions").select("shared_preference").eq("id", suggestionId).eq("org_id", orgId).maybeSingle(),
    supabase.from("creator_relationships").select("preferences").eq("org_id", orgId).eq("creator_id", creatorId).maybeSingle(),
  ]);
  if (!s?.shared_preference) return { error: "Nothing to save." };
  const next = [rel?.preferences, s.shared_preference].filter(Boolean).join("\n").slice(-2000);
  const { error } = await supabase.from("creator_relationships").update({ preferences: next }).eq("org_id", orgId).eq("creator_id", creatorId);
  if (error) return { error: "Couldn't save. Please try again." };
  redirect(`${conv(orgId, creatorId)}&saved=1`);
}

/** Records a step from the inbox (accepted / declined). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function markStage(orgId: string, creatorId: string, productId: string, stage: "accepted" | "declined", _p: ActionResult): Promise<ActionResult> {
  if (![orgId, creatorId, productId].every((x) => UUID.test(x)) || !["accepted", "declined"].includes(stage)) return { error: "Unknown step." };
  const supabase = await createClient();
  const { error } = await supabase.from("creator_pipeline_events").insert({ org_id: orgId, creator_id: creatorId, product_id: productId, stage, note: "From the inbox" });
  if (error) return { error: error.code === "23514" ? error.message : "Couldn't save. Please try again." };
  redirect(conv(orgId, creatorId));
}

// ---------------------------------------------------------------------------
// Samples (step 34)
// ---------------------------------------------------------------------------
const SYSTEMS = ["tiktok_shop", "shopify", "other"] as const;

export async function requestSample(orgId: string, creatorId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(creatorId)) return { error: "Unknown creator." };
  const productId = String(f.get("product_id") ?? "");
  const campaignId = String(f.get("campaign_id") ?? "");
  const path = String(f.get("path") ?? "");
  if (!UUID.test(productId)) return { error: "Pick a product." };
  if (!["tiktok_native", "gifted"].includes(path)) return { error: "Pick how the sample is sent." };
  const cost = num(f, "product_cost_usd", 100_000), ship = num(f, "shipping_cost_usd", 100_000), qty = num(f, "quantity", 10);
  if (cost === undefined || ship === undefined || qty === undefined) return { error: "Check the numbers." };
  const supabase = await createClient();
  const { error } = await supabase.from("sample_requests").insert({
    org_id: orgId, creator_id: creatorId, product_id: productId, campaign_id: UUID.test(campaignId) ? campaignId : null, path,
    sku: String(f.get("sku") ?? "").trim().slice(0, 100) || null, quantity: Math.max(1, Math.round(qty ?? 1)),
    product_cost_usd: cost ?? 0, shipping_cost_usd: ship ?? 0,
    fulfillment_owner: String(f.get("fulfillment_owner") ?? "").trim().slice(0, 100) || null,
    note: String(f.get("note") ?? "").trim().slice(0, 500) || null,
  });
  if (error) {
    if (error.code === "23505") return { error: "This creator already has a sample of this product (live or delivered). No second shipment." };
    if (error.code === "23514") return { error: error.message };
    return { error: "Couldn't save the request. Please try again." };
  }
  redirect(`/app/${orgId}/creators/people/${creatorId}?tab=samples`);
}

/** Moves a sample to its next status (the database enforces the allowed moves, owner approval, cap and budget). */
export async function moveSample(orgId: string, sampleId: string, back: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(sampleId)) return { error: "Unknown sample." };
  if (!back.startsWith(`/app/${orgId}/creators`)) return { error: "Unknown page." };
  const status = String(f.get("status") ?? "");
  const order = String(f.get("external_order_id") ?? "").trim().replace(/^#/, "") || null;
  const system = String(f.get("source_system") ?? "") || null;
  if (system && !(SYSTEMS as readonly string[]).includes(system)) return { error: "Pick where the order lives." };
  if (order && !/^[A-Za-z0-9_.\-]{3,64}$/.test(order)) return { error: "That order ID doesn't look right." };
  const supabase = await createClient();
  const { error } = await supabase.from("sample_events").insert({
    org_id: orgId, sample_id: sampleId, status, external_order_id: order, source_system: system,
    tracking_ref: String(f.get("tracking_ref") ?? "").trim().slice(0, 100) || null,
    note: String(f.get("note") ?? "").trim().slice(0, 500) || null,
  });
  if (error) {
    if (error.code === "23514" || error.code === "42501") return { error: error.message };
    if (error.code === "23505") return { error: "That order ID is already used by another sample." };
    return { error: "Couldn't update. Please try again." };
  }
  redirect(back);
}

/** Applies a pasted status report ("order ID, status" per line) to samples with those order IDs. */
export async function bulkSampleUpdate(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const { parseBulk } = await import("@/lib/creators/samples");
  const { rows, errors } = parseBulk(String(f.get("report") ?? ""));
  if (!rows.length) return { error: errors[0] ?? "Paste at least one line: order ID, status." };
  const supabase = await createClient();
  const { data: samples } = await supabase.from("sample_requests").select("id, external_order_id, status").eq("org_id", orgId)
    .in("external_order_id", rows.map((r) => r.order_id));
  const byOrder = new Map((samples ?? []).map((s) => [s.external_order_id as string, s]));
  let applied = 0, unchanged = 0, unknown = 0, refused = 0;
  for (const r of rows) {
    const s = byOrder.get(r.order_id);
    if (!s) { unknown++; continue; }
    if (s.status === r.status) { unchanged++; continue; }
    const { error } = await supabase.from("sample_events").insert({ org_id: orgId, sample_id: s.id, status: r.status, note: r.note ?? "From a pasted report" });
    if (error) refused++; else { applied++; s.status = r.status; }
  }
  redirect(`/app/${orgId}/creators/samples?applied=${applied}&unchanged=${unchanged}&unknown=${unknown}&refused=${refused}&bad=${errors.length}`);
}

// ---------------------------------------------------------------------------
// Follow-ups (step 35)
// ---------------------------------------------------------------------------

const safeBack = (orgId: string, back: string) => (back.startsWith(`/app/${orgId}/creators`) ? back : `/app/${orgId}/creators`);

/** Asks the kitchen to word the suggested follow-up for one event. */
export async function requestFollowUp(
  orgId: string, creatorId: string, productId: string, campaignId: string | null, kind: FollowUpKind, triggerKey: string, why: string, back: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _p: ActionResult, _f: FormData,
): Promise<ActionResult> {
  if (![orgId, creatorId, productId].every((x) => UUID.test(x)) || (campaignId !== null && !UUID.test(campaignId)) || !(kind in KINDS)) return { error: "Unknown follow-up." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("follow_up_drafts").insert({
    org_id: orgId, creator_id: creatorId, product_id: productId, campaign_id: campaignId, kind, trigger_key: triggerKey.slice(0, 200), why: why.slice(0, 300),
  }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "A follow-up for this event was already written." };
    if (error?.code === "P0D01") return { error: "This is the demo brand, so the AI writer is switched off." };
    if (error?.code === "23514") return { error: error.message };
    return { error: "Couldn't start. Please try again." };
  }
  try {
    await tasks.trigger<typeof writeFollowUp>("write-follow-up", { draftId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `follow-up-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(safeBack(orgId, back));
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function dismissFollowUp(orgId: string, draftId: string, back: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(draftId)) return { error: "Unknown follow-up." };
  const supabase = await createClient();
  const { error } = await supabase.from("follow_up_drafts").update({ dismissed_at: new Date().toISOString() }).eq("id", draftId).eq("org_id", orgId);
  if (error) return { error: "Couldn't dismiss. Please try again." };
  redirect(safeBack(orgId, back));
}

/** Approves the (edited) follow-up, unless the creator has written since (their reply cancels it). */
export async function approveFollowUp(orgId: string, draftId: string, back: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(draftId)) return { error: "Unknown follow-up." };
  const message = String(f.get("message") ?? "").trim();
  if (!message || message.length > 4000) return { error: "Write the message (up to 4,000 characters)." };
  const supabase = await createClient();
  const { data: d } = await supabase.from("follow_up_drafts").select("creator_id, product_id, campaign_id, created_at, dismissed_at").eq("id", draftId).eq("org_id", orgId).maybeSingle();
  if (!d || d.dismissed_at) return { error: "This follow-up was dismissed." };
  const [{ data: newer }, { data: rel }, { data: camp }, { data: claims }, { data: brand }] = await Promise.all([
    supabase.from("creator_messages").select("id").eq("creator_id", d.creator_id).eq("product_id", d.product_id).eq("direction", "in").gt("sent_at", d.created_at).limit(1),
    supabase.from("creator_relationships").select("status").eq("creator_id", d.creator_id).maybeSingle(),
    d.campaign_id ? supabase.from("affiliate_campaigns").select("hypothesis_id, commission_pct, max_commission_pct, flat_fee_usd, max_flat_fee_usd").eq("id", d.campaign_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("product_claims").select("id, claim_text, status, source_type").eq("product_id", d.product_id),
    supabase.from("brand_profiles").select("banned_phrases").eq("org_id", orgId).maybeSingle(),
  ]);
  if ((newer ?? []).length) return { error: "They've written since this was suggested, so it's cancelled. Answer them in the inbox instead." };
  if (rel?.status === "do_not_contact") return { error: "This creator is on your do-not-contact list." };
  const n = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  const g = guardOutreach(message, {
    terms: { commission_pct: n(camp?.commission_pct), max_commission_pct: n(camp?.max_commission_pct), flat_fee_usd: n(camp?.flat_fee_usd), max_flat_fee_usd: n(camp?.max_flat_fee_usd) },
    claims: ((claims ?? []) as Omit<ClaimIn, "has_source">[]).map((c) => ({ ...c, has_source: true })), banned: brand?.banned_phrases ?? [],
  });
  const block = g.findings.find((x) => x.level === "block");
  if (block) return { error: `Not approved: ${block.message}` };
  const { error } = await supabase.from("creator_outreach_approvals").insert({
    org_id: orgId, creator_id: d.creator_id, product_id: d.product_id, hypothesis_id: camp?.hypothesis_id ?? null, campaign_id: d.campaign_id,
    message, brief: "Follow-up in an ongoing conversation.",
  });
  if (error) return { error: "Couldn't save the approval. Please try again." };
  redirect(safeBack(orgId, back));
}

// ---------------------------------------------------------------------------
// Creator results (step 36)
// ---------------------------------------------------------------------------
const PAYMENT_KINDS = ["flat_fee", "bonus", "amplification", "commission", "other", "correction"] as const;

/** Records a payment to a creator (append-only; mistakes are fixed with a correction line). */
export async function recordPayment(orgId: string, creatorId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(creatorId)) return { error: "Unknown creator." };
  const kind = String(f.get("kind") ?? "");
  if (!(PAYMENT_KINDS as readonly string[]).includes(kind)) return { error: "Pick what the payment was for." };
  const raw = String(f.get("amount_usd") ?? "").replace(/[$,\s]/g, "");
  const amount = Number(raw);
  if (!raw || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000) return { error: "Enter the amount in dollars." };
  if (kind !== "correction" && amount < 0) return { error: "Only a correction can be negative." };
  const paidOn = String(f.get("paid_on") ?? "") || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return { error: "Pick the date it was paid." };
  const campaignId = String(f.get("campaign_id") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("creator_payments").insert({
    org_id: orgId, creator_id: creatorId, campaign_id: UUID.test(campaignId) ? campaignId : null, kind,
    amount_usd: Math.round(amount * 100) / 100, paid_on: paidOn, note: String(f.get("note") ?? "").trim().slice(0, 300) || null,
  });
  if (error) return { error: error.code === "23514" ? error.message : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/creators/people/${creatorId}?tab=performance&saved=1`);
}

// ---------------------------------------------------------------------------
// Contacts + email (step 37)
// ---------------------------------------------------------------------------
export async function addContact(orgId: string, creatorId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(creatorId)) return { error: "Unknown creator." };
  const channel = String(f.get("channel") ?? "") as keyof typeof CONTACT_CHANNELS;
  const source = String(f.get("source") ?? "");
  if (!(channel in CONTACT_CHANNELS)) return { error: "Pick a channel." };
  if (!["creator_bio", "creator_shared", "brand_entered"].includes(source)) return { error: "Say where it came from." };
  const value = normaliseContact(channel, String(f.get("value") ?? ""));
  if (!value) return { error: channel === "whatsapp" ? "Use the full international number, like +1 415 555 0100." : channel === "email" ? "That email address doesn't look right." : "That Instagram username doesn't look right." };
  const supabase = await createClient();
  const { error } = await supabase.from("creator_contacts").insert({ org_id: orgId, creator_id: creatorId, channel, value, source });
  if (error) return { error: error.code === "23505" ? "Already saved." : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/creators/people/${creatorId}?saved=1`);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function retireContact(orgId: string, creatorId: string, contactId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (![orgId, creatorId, contactId].every((x) => UUID.test(x))) return { error: "Unknown contact." };
  const supabase = await createClient();
  const { error } = await supabase.from("creator_contacts").update({ retired_at: new Date().toISOString() }).eq("id", contactId).eq("org_id", orgId);
  if (error) return { error: "Couldn't remove it. Please try again." };
  redirect(`/app/${orgId}/creators/people/${creatorId}`);
}

export async function saveEmailSettings(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const fromEmail = normaliseContact("email", String(f.get("from_email") ?? ""));
  const replyDomain = String(f.get("reply_domain") ?? "").trim().toLowerCase().replace(/^@/, "");
  const postal = String(f.get("postal_address") ?? "").trim();
  const fromName = String(f.get("from_name") ?? "").trim().slice(0, 80);
  const limit = Math.round(Number(f.get("daily_limit") ?? 40));
  if (!fromName) return { error: "Add the sender name." };
  if (!fromEmail) return { error: "Add the email address you'll send from (on your verified domain)." };
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(replyDomain)) return { error: "Add the reply domain from Resend (for example abc123.resend.app)." };
  if (postal.length < 10) return { error: "Add your business postal address (the law requires it in every email)." };
  if (!Number.isFinite(limit) || limit < 1 || limit > 500) return { error: "Daily limit must be between 1 and 500." };
  const supabase = await createClient();
  const { error } = await supabase.from("email_settings").upsert({
    org_id: orgId, from_name: fromName, from_email: fromEmail, reply_domain: replyDomain, postal_address: postal.slice(0, 300),
    daily_limit: limit, enabled: f.get("enabled") === "on",
  });
  if (error) return { error: error.code === "42501" ? "Only a brand owner can change email settings." : error.code === "P0D01" ? "Switched off for the demo brand." : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/creators/email?saved=1`);
}

/** Queues an approved message to be emailed by the kitchen. */
export async function requestEmailSend(orgId: string, approvalId: string, kind: "invitation" | "follow_up" | "reply", back: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const contactId = String(f.get("contact_id") ?? "");
  if (![orgId, approvalId, contactId].every((x) => UUID.test(x)) || !["invitation", "follow_up", "reply"].includes(kind)) return { error: "Pick an email address." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const subject = String(f.get("subject") ?? "").trim().slice(0, 120) || null;
  const { data, error } = await supabase.from("email_sends").insert({ org_id: orgId, approval_id: approvalId, contact_id: contactId, kind, subject_hint: subject }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "This message was already emailed to that address." };
    if (error?.code === "23514") return { error: error.message };
    if (error?.code === "P0D01") return { error: "Switched off for the demo brand." };
    return { error: "Couldn't queue the email. Please try again." };
  }
  try {
    await tasks.trigger<typeof sendEmail>("send-email", { sendId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `email-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(safeBack(orgId, back));
}

/** Asks the kitchen to create a $0 Shopify draft order for an approved gifted sample. */
export async function orderInShopify(orgId: string, sampleId: string, back: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(sampleId)) return { error: "Unknown sample." };
  if (!back.startsWith(`/app/${orgId}/creators`)) return { error: "Unknown page." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site." };
  const mode = String(f.get("mode") ?? "");
  if (mode !== "invoice" && mode !== "manual") return { error: "Pick how the creator gives their address." };
  const contact = mode === "invoice" ? String(f.get("contact_id") ?? "") : null;
  if (mode === "invoice" && !UUID.test(contact ?? "")) return { error: "Pick the creator's email address." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("shopify_sample_orders").insert({ org_id: orgId, sample_id: sampleId, mode, contact_id: contact }).select("id").single();
  if (error) {
    if (error.code === "23505") return { error: "This sample already has a Shopify order." };
    if (error.code === "P0D01") return { error: "Switched off for the demo brand." };
    if (error.code === "23514" || error.code === "42501") return { error: error.message };
    return { error: "Couldn't start. Please try again." };
  }
  try {
    await tasks.trigger<typeof createShopifySampleOrder>("create-shopify-sample-order", { requestId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `shopify-sample-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Saved, but couldn't hand it to the kitchen. Please try again in a minute." };
  }
  redirect(back);
}

/** Re-reads the draft order and its shipping from Shopify (backup if an update was missed). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function checkShopifyOrder(orgId: string, requestId: string, back: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(requestId)) return { error: "Unknown order." };
  if (!back.startsWith(`/app/${orgId}/creators`)) return { error: "Unknown page." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site." };
  const supabase = await createClient();
  const { data } = await supabase.from("shopify_sample_orders").select("draft_gid").eq("id", requestId).eq("org_id", orgId).maybeSingle();
  if (!data?.draft_gid) return { error: "There's no Shopify draft to check yet." };
  try {
    await tasks.trigger<typeof checkShopifySampleOrder>("check-shopify-sample-order", { requestId, orgId },
      { concurrencyKey: orgId, idempotencyKey: `shopify-check-${requestId}-${Math.floor(Date.parse(new Date().toISOString()) / 60_000)}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(back);
}
