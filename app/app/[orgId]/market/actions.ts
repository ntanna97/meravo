"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { todayNY } from "@/lib/market/sales";
import type { marketSnapshot } from "@/src/trigger/market";

/** Platform admins only: take today's snapshot now (costs about 25 cents of Apify, inside the tracker's monthly cap). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function snapshotNow(orgId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: admin } = await supabase.rpc("is_platform_admin");
  if (!admin) return { error: "Only a Meravo admin can start the tracker by hand." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site. Use meravo.vercel.app." };
  try {
    await tasks.trigger<typeof marketSnapshot>("market-snapshot", { manual: true }, { idempotencyKey: `market-manual-${todayNY()}` });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/market?started=1`);
}
