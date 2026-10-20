"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { guardHypothesis, type ClaimIn } from "@/lib/content/hypotheses";
import type { generateHypotheses } from "@/src/trigger/generate-hypotheses";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Records the request (as the signed-in user, so RLS applies) and hands it to the kitchen.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestHypotheses(orgId: string, productId: string, _p: ActionResult): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(productId)) return { error: "Unknown product." };
  if (!process.env.TRIGGER_SECRET_KEY) {
    return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  }
  const supabase = await createClient();
  const { data: running } = await supabase
    .from("hypothesis_runs")
    .select("id")
    .eq("product_id", productId)
    .eq("kind", "ideas")
    .in("status", ["pending", "running"])
    .limit(1);
  if (running && running.length > 0) return { error: "Ideas are already being written for this product." };

  const { data, error } = await supabase
    .from("hypothesis_runs")
    .insert({ org_id: orgId, product_id: productId })
    .select("id")
    .single();
  if (error || !data) return { error: "Couldn't start. Please try again." };
  try {
    await tasks.trigger<typeof generateHypotheses>(
      "generate-hypotheses",
      { hypothesisRunId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `hypotheses-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/products/${productId}#ideas`);
}

const text = (f: FormData, k: string, max: number) => {
  const v = String(f.get(k) ?? "").trim();
  return v ? v.slice(0, max) : null;
};

// Approve (optionally with your own wording) or reject an idea. Each decision is a new row.
export async function decideHypothesis(
  orgId: string, productId: string, hypothesisId: string, _p: ActionResult, f: FormData,
): Promise<ActionResult> {
  if (![orgId, productId, hypothesisId].every((x) => UUID.test(x))) return { error: "Unknown idea." };
  const decision = f.get("decision") === "reject" ? "reject" : f.get("decision") === "approve" ? "approve" : null;
  if (!decision) return { error: "Pick approve or reject." };
  const supabase = await createClient();

  const { data: h } = await supabase
    .from("creative_hypotheses")
    .select("title, hypothesis, example_hook_line, creative_outline")
    .eq("id", hypothesisId)
    .maybeSingle();
  if (!h) return { error: "Unknown idea." };
  const editedTitle = text(f, "edited_title", 200);
  const editedHypothesis = text(f, "edited_hypothesis", 1000);
  const edited_title = editedTitle && editedTitle !== h.title ? editedTitle : null;
  const edited_hypothesis = editedHypothesis && editedHypothesis !== h.hypothesis ? editedHypothesis : null;

  // Your own wording gets the same safety check as the AI's.
  if (decision === "approve" && (edited_title || edited_hypothesis)) {
    const [{ data: claims }, { data: brand }] = await Promise.all([
      supabase.from("product_claims").select("id, claim_text, status, source_type").eq("product_id", productId).eq("status", "verified"),
      supabase.from("brand_profiles").select("banned_phrases").eq("org_id", orgId).maybeSingle(),
    ]);
    const g = guardHypothesis(
      {
        title: edited_title ?? h.title, hypothesis: edited_hypothesis ?? h.hypothesis,
        example_hook_line: h.example_hook_line ?? "", creative_outline: h.creative_outline ?? "",
        claim_refs: [], pattern_refs: [1], video_refs: [],
      },
      {
        claims: ((claims ?? []) as Omit<ClaimIn, "has_source">[]).map((c) => ({ ...c, has_source: true })),
        banned: brand?.banned_phrases ?? [], patternCount: 1, exampleCount: 0,
      },
    );
    const block = g.findings.find((x) => x.level === "block");
    if (block) return { error: `Your edit didn't pass the safety check: ${block.message}` };
  }

  const { error } = await supabase.from("hypothesis_decisions").insert({
    org_id: orgId, hypothesis_id: hypothesisId, decision, edited_title, edited_hypothesis, note: text(f, "note", 1000),
  });
  if (error) {
    if (error.code === "23514") return { error: "This idea was blocked by the safety check, so it can't be approved." };
    return { error: "Couldn't save your decision. Please try again." };
  }
  if (f.get("return_to") === "briefs") redirect(`/app/${orgId}/briefs#brief-${hypothesisId}`);
  redirect(`/app/${orgId}/products/${productId}#idea-${hypothesisId}`);
}
