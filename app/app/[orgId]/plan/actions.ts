"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { checkPlan, type MediaPlan } from "@/lib/agency/plan";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code?: string) => code === "P0D01" ? "This is the demo brand, so nothing can be saved." : code === "42501" ? "Only an owner of this client can do that." : code === "23514" ? "The database refused that plan. Check the channels add up to the total." : "Couldn't save. Please try again.";

/** Every save is a new version of that month's plan; nothing is overwritten. */
export async function savePlan(orgId: string, plan: MediaPlan, note: string): Promise<{ error?: string }> {
  if (!UUID.test(orgId)) return { error: "Unknown client." };
  const clean: MediaPlan = {
    month: String(plan?.month ?? ""), total: Math.round(Number(plan?.total) * 100) / 100,
    channels: (Array.isArray(plan?.channels) ? plan.channels : []).map((c) => ({ channel: String(c?.channel ?? "").trim().slice(0, 80), budget: Math.round(Number(c?.budget) * 100) / 100 })).filter((c) => c.channel || c.budget),
    targetRoas: plan?.targetRoas ? Number(plan.targetRoas) : null, targetCpa: plan?.targetCpa ? Number(plan.targetCpa) : null, targetMer: plan?.targetMer ? Number(plan.targetMer) : null,
  };
  const problems = checkPlan(clean);
  if (problems.length) return { error: problems.join(" ") };
  const supabase = await createClient();
  const { error } = await supabase.from("media_plans").insert({
    org_id: orgId, month: `${clean.month}-01`, total_usd: clean.total, channels: clean.channels,
    target_roas: clean.targetRoas, target_cpa: clean.targetCpa, target_mer: clean.targetMer, note: note.trim().slice(0, 1000) || null,
  });
  if (error) return { error: fail(error.code) };
  revalidatePath(`/app/${orgId}`, "layout");
  return {};
}

export async function approvePlan(orgId: string, planId: string): Promise<void> {
  if (!UUID.test(orgId) || !UUID.test(planId)) return;
  const supabase = await createClient();
  await supabase.from("media_plan_approvals").insert({ org_id: orgId, plan_id: planId });
  revalidatePath(`/app/${orgId}`, "layout");
}
