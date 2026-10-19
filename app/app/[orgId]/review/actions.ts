"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "@/components/action-form";
import { TAXONOMY } from "@/lib/content/tags";
import { CREDENTIALS, parseReviewForm, RUBRIC_VERSION } from "@/lib/content/review";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Save one expert review (a new row every time; the newest wins), then go to the next video.
export async function submitReview(orgId: string, videoId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(videoId)) return { error: "Unknown video." };
  const parsed = parseReviewForm(f, TAXONOMY);
  if (!parsed.ok) return { error: parsed.error };

  const supabase = await createClient();
  const { error } = await supabase.from("content_tag_reviews").insert({
    org_id: orgId,
    video_id: videoId,
    rubric_version: RUBRIC_VERSION,
    ...parsed.value,
  });
  if (error) {
    if (error.code === "42501") return { error: "Only reviewers for this brand can save reviews. Ask the brand owner to add you on the Expert review tab." };
    if (error.code === "23514") return { error: "This video has no AI labels to approve yet. Use “Save corrections” instead." };
    return { error: "Couldn't save the review. Please try again." };
  }

  if (f.get("then") === "next") {
    const { data } = await supabase.rpc("review_queue", { p_org: orgId, p_done: false, p_limit: 1 });
    const next = (data as { video_id: string }[] | null)?.[0]?.video_id;
    if (next) redirect(`/app/${orgId}/library/${next}?review=1`);
    redirect(`/app/${orgId}/review?all_done=1`);
  }
  redirect(`/app/${orgId}/library/${videoId}?saved=1`);
}

// Brand owner adds themselves (or updates their own credential) as a reviewer.
export async function addMyselfAsReviewer(orgId: string, _p: ActionResult, f: FormData): Promise<ActionResult> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const display_name = String(f.get("display_name") ?? "").trim().slice(0, 80);
  const credential = String(f.get("credential") ?? "");
  if (!display_name) return { error: "Add the name reviewers will see." };
  if (!Object.prototype.hasOwnProperty.call(CREDENTIALS, credential)) return { error: "Pick a credential." };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Please sign in again." };

  const { data: existing } = await supabase
    .from("org_reviewers")
    .select("id")
    .eq("org_id", orgId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  const { error } = existing
    ? await supabase.from("org_reviewers").update({ display_name, credential, active: true }).eq("id", existing.id)
    : await supabase.from("org_reviewers").insert({ org_id: orgId, user_id: auth.user.id, display_name, credential });
  if (error) {
    if (error.code === "42501") return { error: "Only the brand owner can add reviewers." };
    return { error: "Couldn't save. Please try again." };
  }
  redirect(`/app/${orgId}/review`);
}

// Brand owner pauses or restores a reviewer. Past reviews stay; a paused reviewer can't add new ones.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function setReviewerActive(orgId: string, reviewerId: string, active: boolean, _p: ActionResult): Promise<ActionResult> {
  if (!UUID.test(orgId) || !UUID.test(reviewerId)) return { error: "Unknown reviewer." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("org_reviewers").update({ active }).eq("id", reviewerId).eq("org_id", orgId).select("id");
  if (error || !data?.length) return { error: "Only the brand owner can change reviewers." };
  redirect(`/app/${orgId}/review`);
}
