"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { BUDGETS, CHANNELS } from "@/lib/completeness";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string, max: number) => {
  const v = String(f.get(k) ?? "").trim();
  return v === "" ? null : v.slice(0, max);
};

export async function saveBrandProfile(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };

  const banned = Array.from(
    new Set(
      String(f.get("banned_phrases") ?? "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => s.slice(0, 200)),
    ),
  ).slice(0, 200);
  const channels = f.getAll("channels").map(String).filter((c) => c in CHANNELS);
  const budget = String(f.get("monthly_budget") ?? "");

  const supabase = await createClient();
  const { error } = await supabase.from("brand_profiles").upsert(
    {
      org_id: orgId,
      positioning: text(f, "positioning", 1000),
      target_audience: text(f, "target_audience", 1000),
      tone_of_voice: text(f, "tone_of_voice", 1000),
      banned_phrases: banned,
      channel_priorities: channels,
      monthly_budget: budget in BUDGETS ? budget : null,
      notes: text(f, "notes", 5000),
    },
    { onConflict: "org_id" },
  );
  if (error) return { error: "Couldn't save. Please try again." };
  redirect(`/app/${orgId}/brand?saved=1`);
}
