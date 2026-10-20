"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { guardHypothesis, type ClaimIn } from "@/lib/content/hypotheses";
import { STAGES } from "@/lib/creators/match";
import type { matchCreators } from "@/src/trigger/match-creators";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ask the kitchen to score creators for one approved idea.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestShortlist(orgId: string, productId: string, hypothesisId: string, _p: ActionResult): Promise<ActionResult> {
  if (![orgId, productId, hypothesisId].every((x) => UUID.test(x))) return { error: "Unknown idea." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("creator_shortlists")
    .insert({ org_id: orgId, product_id: productId, hypothesis_id: hypothesisId })
    .select("id")
    .single();
  if (error || !data) return { error: error?.code === "23514" ? "Approve the idea before finding creators for it." : "Couldn't start. Please try again." };
  try {
    await tasks.trigger<typeof matchCreators>(
      "match-creators",
      { shortlistId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `creators-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/creators/${data.id}`);
}

// Approve the message + brief for one creator × product (each approval is a new version).
export async function approveOutreach(
  orgId: string, shortlistId: string, creatorId: string, productId: string, hypothesisId: string, _p: ActionResult, f: FormData,
): Promise<ActionResult> {
  if (![orgId, shortlistId, creatorId, productId, hypothesisId].every((x) => UUID.test(x))) return { error: "Unknown creator." };
  const message = String(f.get("message") ?? "").trim();
  const brief = String(f.get("brief") ?? "").trim();
  if (!message || message.length > 4000) return { error: "Write a message (up to 4,000 characters)." };
  if (!brief || brief.length > 8000) return { error: "The brief is empty or too long." };
  if (message.includes("[ADD YOUR OFFER")) return { error: "Replace [ADD YOUR OFFER…] with what you're offering before approving." };

  const supabase = await createClient();
  const [{ data: claims }, { data: brand }] = await Promise.all([
    supabase.from("product_claims").select("id, claim_text, status, source_type").eq("product_id", productId).eq("status", "verified"),
    supabase.from("brand_profiles").select("banned_phrases").eq("org_id", orgId).maybeSingle(),
  ]);
  // The message gets the AI-idea safety check (banned words, medical wording, unbacked "clinically proven").
  // Percentages are allowed here, because offers often have them ("15% commission").
  const g = guardHypothesis(
    { title: "", hypothesis: message, example_hook_line: "", creative_outline: "", claim_refs: [], pattern_refs: [1], video_refs: [] },
    { claims: ((claims ?? []) as Omit<ClaimIn, "has_source">[]).map((c) => ({ ...c, has_source: true })), banned: brand?.banned_phrases ?? [], patternCount: 1, exampleCount: 0 },
  );
  const block = g.findings.find((x) => x.level === "block" && x.code !== "invented_number");
  if (block) return { error: `The message didn't pass the safety check: ${block.message}` };

  const { error } = await supabase.from("creator_outreach_approvals").insert({
    org_id: orgId, creator_id: creatorId, product_id: productId, hypothesis_id: hypothesisId, message, brief,
  });
  if (error) return { error: "Couldn't save the approval. Please try again." };
  redirect(`/app/${orgId}/creators/${shortlistId}?approved=1#c-${creatorId}`);
}

// Record a stage change (the brand did the real-world step itself).
export async function moveStage(
  orgId: string, shortlistId: string, creatorId: string, productId: string, hypothesisId: string, _p: ActionResult, f: FormData,
): Promise<ActionResult> {
  if (![orgId, shortlistId, creatorId, productId, hypothesisId].every((x) => UUID.test(x))) return { error: "Unknown creator." };
  const stage = String(f.get("stage") ?? "");
  if (!Object.prototype.hasOwnProperty.call(STAGES, stage)) return { error: "Pick a stage." };
  const note = String(f.get("note") ?? "").trim().slice(0, 1000) || null;
  const supabase = await createClient();
  const { error } = await supabase.from("creator_pipeline_events").insert({
    org_id: orgId, creator_id: creatorId, product_id: productId, hypothesis_id: hypothesisId, stage, note,
  });
  if (error) return { error: error.code === "23514" ? error.message : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/creators/${shortlistId}#c-${creatorId}`);
}
