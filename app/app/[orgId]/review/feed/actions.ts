"use server";

import { createClient } from "@/lib/supabase/server";
import { FLAGS } from "@/lib/review/ratings";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^\d{15,22}$/;

export type RatingInput =
  | { kind: "score"; tiktok_id: string; would_sell: number; hook: number | null; flags: string[] }
  | { kind: "pair"; a: string; b: string; winner: "a" | "b" | "tie" };

/** Saves one rating. The database checks the person may rate and that the video belongs to this brand. */
export async function submitRating(orgId: string, input: RatingInput): Promise<{ error?: string }> {
  if (!UUID.test(orgId)) return { error: "Unknown brand." };
  const supabase = await createClient();
  let row: Record<string, unknown>;
  if (input.kind === "score") {
    if (!ID.test(input.tiktok_id) || !Number.isInteger(input.would_sell) || input.would_sell < 1 || input.would_sell > 5) return { error: "Pick 1–5 for “Would this sell?”" };
    if (input.hook !== null && (!Number.isInteger(input.hook) || input.hook < 1 || input.hook > 5)) return { error: "Hook must be 1–5." };
    const flags = input.flags.filter((f) => f in FLAGS);
    row = { org_id: orgId, kind: "score", tiktok_id: input.tiktok_id, would_sell: input.would_sell, hook: input.hook, flags };
  } else {
    if (!ID.test(input.a) || !ID.test(input.b) || input.a === input.b || !["a", "b", "tie"].includes(input.winner)) return { error: "Unknown videos." };
    row = { org_id: orgId, kind: "pair", tiktok_id: input.a, other_tiktok_id: input.b, winner: input.winner };
  }
  const { error } = await supabase.from("content_ratings").insert(row);
  if (error) {
    if (error.code === "42501") return { error: "Only the brand's owners and named reviewers can rate. Ask an owner to add you on the Label check tab." };
    return { error: "Couldn't save that rating. Please try again." };
  }
  return {};
}
