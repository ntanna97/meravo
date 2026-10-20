"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { guardHypothesis, type ClaimIn } from "@/lib/content/hypotheses";
import type { generateListing } from "@/src/trigger/generate-listing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Record-and-enqueue: the kitchen writes the listing.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestListing(orgId: string, productId: string, _p: ActionResult): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(productId)) return { error: "Unknown product." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data: running } = await supabase.from("listing_drafts").select("id").eq("product_id", productId).in("status", ["pending", "running"]).limit(1);
  if (running?.length) return { error: "A listing is already being written for this product." };
  const { data, error } = await supabase.from("listing_drafts").insert({ org_id: orgId, product_id: productId }).select("id").single();
  if (error || !data) return { error: "Couldn't start. Please try again." };
  try {
    await tasks.trigger<typeof generateListing>(
      "generate-listing",
      { draftId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `listing-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/launch/${productId}`);
}

// Approve the final wording (each approval is a new version). Your edits get the same safety check.
export async function approveListing(orgId: string, productId: string, draftId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (![orgId, productId, draftId].every((x) => UUID.test(x))) return { error: "Unknown draft." };
  const final_title = String(f.get("title") ?? "").trim();
  const final_description = String(f.get("description") ?? "").trim();
  const final_points = String(f.get("points") ?? "").split(/\r?\n/).map((s) => s.replace(/^[•\-\s]+/, "").trim()).filter(Boolean).slice(0, 8);
  if (!final_title || final_title.length > 255) return { error: "The title must be 1–255 characters." };
  if (!final_description || final_description.length > 5000) return { error: "The description must be 1–5,000 characters." };

  const supabase = await createClient();
  const [{ data: claims }, { data: brand }] = await Promise.all([
    supabase.from("product_claims").select("id, claim_text, status, source_type").eq("product_id", productId).eq("status", "verified"),
    supabase.from("brand_profiles").select("banned_phrases").eq("org_id", orgId).maybeSingle(),
  ]);
  const g = guardHypothesis(
    { title: final_title, hypothesis: [final_description, ...final_points].join("\n"), example_hook_line: "", creative_outline: "", claim_refs: [], pattern_refs: [1], video_refs: [] },
    { claims: ((claims ?? []) as Omit<ClaimIn, "has_source">[]).map((c) => ({ ...c, has_source: true })), banned: brand?.banned_phrases ?? [], patternCount: 1, exampleCount: 0 },
  );
  const block = g.findings.find((x) => x.level === "block");
  if (block) return { error: `Your wording didn't pass the safety check: ${block.message}` };

  const { error } = await supabase.from("listing_approvals").insert({
    org_id: orgId, draft_id: draftId, final_title, final_description, final_points, note: String(f.get("note") ?? "").trim().slice(0, 1000) || null,
  });
  if (error) return { error: error.code === "23514" ? "Only finished drafts that passed the safety check can be approved." : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/launch/${productId}?approved=1`);
}
