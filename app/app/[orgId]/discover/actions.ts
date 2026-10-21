"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { cleanKeyword, parseTags } from "@/lib/discover/discover";
import type { refreshTopContent } from "@/src/trigger/discover";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Owner saves the feed settings (weekly refresh on/off, category hashtags, ad keyword, country). */
export async function saveTopContentSettings(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const tags = parseTags(String(f.get("category_tags") ?? ""));
  const rawKeyword = String(f.get("ad_keyword") ?? "").trim();
  const keyword = rawKeyword ? cleanKeyword(rawKeyword) : null;
  if (rawKeyword && !keyword) return { error: "The ad keyword can only use letters, numbers, spaces, & and -." };
  const region = String(f.get("region") ?? "US").toUpperCase();
  if (!/^[A-Z]{2}$/.test(region)) return { error: "Pick a country." };
  const supabase = await createClient();
  const { error } = await supabase.from("discover_settings").upsert(
    { org_id: orgId, enabled: f.get("enabled") === "on", category_tags: tags, ad_keyword: keyword, region }, { onConflict: "org_id" });
  if (error) {
    if (error.code === "P0D01") return { error: "Switched off for the demo brand." };
    if (error.code === "42501") return { error: "Only a brand owner can change these settings." };
    if (error.code === "23514") return { error: error.message };
    return { error: "Couldn't save. Please try again." };
  }
  redirect(`/app/${orgId}/discover?saved=1`);
}

/** Owner asks for a refresh now (uses the brand's monthly collection budget). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function refreshTopContentNow(orgId: string, _p: ActionResult, _f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site. Use meravo.vercel.app." };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const [{ data: role }, { data: s }, { data: org }] = await Promise.all([
    supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
    supabase.from("discover_settings").select("org_id").eq("org_id", orgId).maybeSingle(),
    supabase.from("organizations").select("is_demo").eq("id", orgId).maybeSingle(),
  ]);
  if (role?.role !== "owner") return { error: "Only a brand owner can start a refresh (it uses the collection budget)." };
  if (org?.is_demo) return { error: "Switched off for the demo brand." };
  if (!s) return { error: "Save the settings first." };
  const { data: running } = await supabase.from("content_collections").select("id").eq("org_id", orgId).neq("purpose", "manual")
    .in("status", ["pending", "running"]).limit(1);
  if (running?.length) return { error: "A refresh is already running." };
  try {
    await tasks.trigger<typeof refreshTopContent>("refresh-top-content", { orgId },
      { concurrencyKey: orgId, idempotencyKey: `top-content-now-${orgId}-${Math.floor(Date.parse(new Date().toISOString()) / 600_000)}`, tags: [`org_${orgId}`] });
  } catch {
    return { error: "Couldn't hand this to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/discover?refreshing=1`);
}
