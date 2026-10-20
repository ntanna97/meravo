"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { weekOf } from "@/lib/briefs/briefs";
import type { generateHypotheses } from "@/src/trigger/generate-hypotheses";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ask the kitchen for this week's three briefs for one hero product (uses the creative-ideas job).
export async function requestWeeklyBriefs(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  const productId = String(f.get("product_id") ?? "");
  if (!UUID.test(orgId) || !UUID.test(productId)) return { error: "Pick a hero product." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const week = weekOf(new Date());
  const { data: running } = await supabase
    .from("hypothesis_runs").select("id").eq("product_id", productId).eq("kind", "weekly_brief").in("status", ["pending", "running"]).limit(1);
  if (running?.length) return { error: "This week's briefs are already being written for that product." };
  const { data, error } = await supabase
    .from("hypothesis_runs").insert({ org_id: orgId, product_id: productId, kind: "weekly_brief", week_of: week }).select("id").single();
  if (error || !data) return { error: "Couldn't start. Please try again." };
  try {
    await tasks.trigger<typeof generateHypotheses>(
      "generate-hypotheses",
      { hypothesisRunId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `briefs-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/briefs?product=${productId}`);
}
