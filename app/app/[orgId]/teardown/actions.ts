"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import type { runTeardowns } from "@/src/trigger/run-teardowns";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Records the request, then hands it to the kitchen. The kitchen picks the videos, checks budgets,
// downloads, analyses and deletes them.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestTeardowns(orgId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("teardown_runs").insert({ org_id: orgId }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "A breakdown is already running for this brand." };
    if (error?.code === "P0D01") return { error: "This is the demo brand, so breakdowns are switched off." };
    return { error: "Couldn't start. Please try again." };
  }
  try {
    await tasks.trigger<typeof runTeardowns>(
      "run-teardowns",
      { teardownRunId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `teardowns-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/teardown`);
}
