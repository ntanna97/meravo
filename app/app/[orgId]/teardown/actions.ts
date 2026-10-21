"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import type { runTeardowns } from "@/src/trigger/run-teardowns";
import type { collectContent } from "@/src/trigger/collect-content";
import { parseHandle } from "@/lib/content/apify";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Records the request, then hands it to the kitchen. The kitchen picks the videos, checks budgets,
// downloads, analyses and deletes them.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function requestTeardowns(orgId: string, competitorId: string | null, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || (competitorId !== null && !UUID.test(competitorId))) return { error: "Unknown brand." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("teardown_runs").insert({ org_id: orgId, competitor_id: competitorId }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "A breakdown is already running for this brand. One at a time." };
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

/** Adds a rival TikTok account to watch. Private to this brand. */
export async function addCompetitor(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const handle = parseHandle(String(f.get("handle") ?? ""));
  if (!handle) return { error: "Enter their TikTok username, like @glowrecipe." };
  const name = String(f.get("name") ?? "").trim().slice(0, 80) || handle;
  const supabase = await createClient();
  const { error } = await supabase.from("brand_competitors").insert({ org_id: orgId, name, handle });
  if (error) return { error: error.code === "23505" ? "You're already watching that account." : "Couldn't add it. Please try again." };
  redirect(`/app/${orgId}/teardown#competitors`);
}

/** Collects a competitor's 30 most popular public videos (text and numbers only, like any collection). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function collectCompetitor(orgId: string, competitorId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(competitorId)) return { error: "Unknown competitor." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site. Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data: c } = await supabase.from("brand_competitors").select("handle, name").eq("id", competitorId).eq("org_id", orgId).maybeSingle();
  if (!c) return { error: "Unknown competitor." };
  const { data, error } = await supabase.from("content_collections")
    .insert({ org_id: orgId, competitor_id: competitorId, name: `Competitor: ${c.name}`.slice(0, 120), query_type: "profile", terms: [c.handle], per_term: 30, sort: "most_liked", date_range: "all", depth: "standard" })
    .select("id").single();
  if (error || !data) return { error: error?.code === "P0D01" ? "Switched off in the demo." : "Couldn't start. Please try again." };
  try {
    await tasks.trigger<typeof collectContent>(
      "collect-content",
      { collectionId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `collect-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/teardown#competitors`);
}

/** "Break this down" / "Break down selected": up to 4 library videos or kept Top ads the brand picked. */
export async function breakDownPicked(orgId: string, back: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  if (!back.startsWith(`/app/${orgId}/`)) return { error: "Unknown page." };
  const { parsePicks } = await import("@/lib/teardown/side-by-side");
  const only = f.get("only");
  const picks = parsePicks(only ? [String(only)] : f.getAll("pick").map(String));
  if (picks.tooMany) return { error: "Pick up to 4 videos at a time." };
  if (!picks.videos.length && !picks.ads.length) return { error: "Tick at least one video first." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The AI kitchen isn't connected on this copy of the site (previews can't run it). Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("teardown_runs")
    .insert({ org_id: orgId, kind: "picked", picked_videos: picks.videos, picked_ads: picks.ads }).select("id").single();
  if (error || !data) {
    if (error?.code === "23505") return { error: "A breakdown is already running for this brand. Try again when it finishes (a few minutes)." };
    if (error?.code === "P0D01") return { error: "This is the demo brand, so breakdowns are switched off." };
    if (error?.code === "23514") return { error: error.message };
    return { error: "Couldn't start. Please try again." };
  }
  try {
    await tasks.trigger<typeof runTeardowns>("run-teardowns", { teardownRunId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `teardowns-${data.id}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/teardown?picked=1`);
}
