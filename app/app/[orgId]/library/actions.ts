"use server";

import { redirect } from "next/navigation";
import { tasks } from "@trigger.dev/sdk";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { parseTerms } from "@/lib/content/apify";
import type { collectContent } from "@/src/trigger/collect-content";
import type { tagVideos } from "@/src/trigger/tag-videos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pick = <T extends string>(v: FormDataEntryValue | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(String(v) as T) ? (String(v) as T) : fallback;

export async function createCollection(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const query_type = pick(f.get("query_type"), ["hashtag", "keyword"] as const, "hashtag");
  const terms = parseTerms(String(f.get("terms") ?? ""), query_type);
  if (terms.length === 0) return { error: "Add at least one hashtag or keyword." };
  const per_term = Math.min(200, Math.max(10, Number(f.get("per_term")) || 50));
  const sort = pick(f.get("sort"), ["relevant", "most_liked", "latest"] as const, "relevant");
  const date_range = pick(f.get("date_range"), ["all", "week", "month", "3_months", "6_months"] as const, "all");
  const depth = pick(f.get("depth"), ["standard", "deep"] as const, "standard");
  const name = String(f.get("name") ?? "").trim().slice(0, 120) || terms.map((t) => (query_type === "hashtag" ? `#${t}` : t)).join(", ").slice(0, 120);

  if (!process.env.TRIGGER_SECRET_KEY) {
    return { error: "The kitchen isn't connected on this copy of the site (previews can't collect). Use meravo.vercel.app." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("content_collections")
    .insert({ org_id: orgId, name, query_type, terms, per_term, sort, date_range, depth })
    .select("id")
    .single();
  if (error || !data) return { error: "Couldn't start the collection. Please try again." };

  try {
    await tasks.trigger<typeof collectContent>(
      "collect-content",
      { collectionId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `collect-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand the collection to the kitchen. Please try again." };
  }
  redirect(`/app/${orgId}/library?c=${data.id}`);
}

// Manually (re)queue AI labels for a collection's unlabelled videos.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function startTagging(orgId: string, collectionId: string, _p: ActionResult): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(collectionId)) return { error: "Unknown collection." };
  if (!process.env.TRIGGER_SECRET_KEY) return { error: "The kitchen isn't connected on this copy of the site." };
  const supabase = await createClient();
  const { data: running } = await supabase
    .from("content_tag_runs")
    .select("id")
    .eq("collection_id", collectionId)
    .in("status", ["pending", "running"])
    .limit(1);
  if (running && running.length) return { error: "Labelling is already running for this collection." };
  const { data, error } = await supabase
    .from("content_tag_runs")
    .insert({ org_id: orgId, collection_id: collectionId })
    .select("id")
    .single();
  if (error || !data) return { error: "Couldn't start labelling." };
  try {
    await tasks.trigger<typeof tagVideos>(
      "tag-videos",
      { tagRunId: data.id, orgId },
      { concurrencyKey: orgId, idempotencyKey: `tag-${data.id}`, tags: [`org_${orgId}`] },
    );
  } catch {
    return { error: "Couldn't hand labelling to the kitchen." };
  }
  redirect(`/app/${orgId}/library?c=${collectionId}`);
}
