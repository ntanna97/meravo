"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import type { factCheck } from "@/src/trigger/fact-check";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Records the request (as the signed-in user, so RLS applies) and hands it to the kitchen.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestFactCheck(orgId: string, productId: string, _p: ActionResult): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(productId)) return { error: "Unknown product." };
  if (!process.env.TRIGGER_SECRET_KEY) {
    return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  }
  const supabase = await createClient();

  const { data: running } = await supabase
    .from("fact_checks")
    .select("id")
    .eq("product_id", productId)
    .in("status", ["pending", "running"])
    .limit(1);
  if (running && running.length > 0) return { error: "A check is already running for this product." };

  const { data, error } = await supabase
    .from("fact_checks")
    .insert({ org_id: orgId, product_id: productId })
    .select("id")
    .single();
  if (error || !data) return { error: "Couldn't start the check. Please try again." };

  try {
    await tasks.trigger<typeof factCheck>(
      "fact-check",
      { checkId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `fact-check-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand the check to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/products/${productId}#fact-check`);
}
