"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { parseCompareIds } from "@/lib/teardown/side-by-side";
import type { writeReferenceBrief } from "@/src/trigger/write-reference-brief";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Write a brief" from 1–4 finished breakdowns, for one product. */
export async function requestReferenceBrief(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const productId = String(f.get("product_id") ?? "");
  if (!UUID.test(productId)) return { error: "Pick the product this brief is for." };
  const teardownIds = parseCompareIds(f.getAll("td").map(String));
  if (!teardownIds.length) return { error: "Pick at least one breakdown." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("reference_briefs").insert({ org_id: orgId, product_id: productId, teardown_ids: teardownIds }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "A brief is already being written for this brand. Try again in a minute." };
    if (error?.code === "P0D01") return { error: "This is the demo brand, so AI is switched off." };
    if (error?.code === "23514") return { error: error.message };
    if (error?.code === "23503") return { error: "That product isn't in this brand." };
    return { error: "Couldn't start. Please try again." };
  }
  try {
    await tasks.trigger<typeof writeReferenceBrief>("write-reference-brief", { briefId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `reference-brief-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/briefs/ref/${data.id}`);
}

/** Approve or reject a finished brief (append-only; newest decision wins). */
export async function decideReferenceBrief(orgId: string, briefId: string, decision: "approve" | "reject", _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(briefId)) return { error: "Unknown brief." };
  const supabase = await createClient();
  const { error } = await supabase.from("reference_brief_decisions").insert({
    org_id: orgId, brief_id: briefId, decision, note: String(f.get("note") ?? "").trim().slice(0, 1000) || null,
  });
  if (error) return { error: error.code === "23514" || error.code === "42501" ? error.message : "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/briefs/ref/${briefId}?decided=${decision}`);
}

/** Make a private share link for an approved brief (creator or agency version). */
export async function createShareLink(orgId: string, briefId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(briefId)) return { error: "Unknown brief." };
  const view = f.get("view") === "agency" ? "agency" : "creator";
  const supabase = await createClient();
  const { error } = await supabase.from("brief_shares").insert({ org_id: orgId, brief_id: briefId, view });
  if (error) return { error: error.code === "23514" || error.code === "42501" ? error.message : "Couldn't make the link. Please try again." };
  redirect(`/app/${orgId}/briefs/ref/${briefId}?shared=1#share`);
}

/** Turn a share link off (it stops working straight away). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function turnOffShareLink(orgId: string, briefId: string, shareId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(briefId) || !UUID.test(shareId)) return { error: "Unknown link." };
  const supabase = await createClient();
  const { error } = await supabase.from("brief_shares").update({ revoked_at: new Date().toISOString() }).eq("id", shareId).eq("org_id", orgId);
  if (error) return { error: error.code === "23514" ? error.message : "Couldn't turn it off. Please try again." };
  redirect(`/app/${orgId}/briefs/ref/${briefId}#share`);
}
