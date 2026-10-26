"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { loadListingState, loadRanking } from "@/lib/sku/load";
import { pilotListings, toWrite } from "@/lib/sku/pilot-listings";
import type { generateListing } from "@/src/trigger/generate-listing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PRD P2 · L2: write TikTok Shop listings for the whole launch wave in one go. The pilot is re-computed here (never
// taken from the browser); products whose listing is being written, ready or approved are skipped. Record-and-enqueue:
// the kitchen writes each listing with the same launch-kit rules (verified claims only, safety check, missing facts).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function writePilotListings(orgId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("is_demo").eq("id", orgId).maybeSingle();
  if (!org) return { error: "Unknown brand." };
  if (org.is_demo) return { error: "The demo brand can't use AI. Create your own brand to write listings." };

  const { top } = await loadRanking(supabase, orgId);
  const ids = toWrite(pilotListings(top.map((t) => t.product_id), await loadListingState(supabase, orgId, top.map((t) => t.product_id))));
  if (!ids.length) return { error: "All three already have a listing that's being written, ready or approved." };

  let started = 0;
  for (const productId of ids) {
    const { data, error } = await supabase.from("listing_drafts").insert({ org_id: orgId, product_id: productId }).select("id").single();
    if (error || !data) continue;
    try {
      await tasks.trigger<typeof generateListing>(
        "generate-listing",
        { draftId: data.id, orgId },
        { concurrencyKey: orgId, idempotencyKey: `listing-${data.id}`, tags: [`org_${orgId}`, "pilot"] },
      );
      started++;
    } catch {
      // The draft stays "pending"; the page shows it and the brand can retry from the product's launch page.
    }
  }
  if (!started) return { error: "Couldn't hand these to the kitchen. Please try again." };
  redirect(`/app/${orgId}/launch/priority?writing=${started}#pilot`);
}
