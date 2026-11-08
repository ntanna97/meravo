"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { feedById } from "@/lib/skills/feeds";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROWS = 20000;

/** Save an uploaded feed. The browser already matched the headers; rows arrive keyed by our column keys. */
export async function saveFeedUpload(orgId: string, feedId: string, fileName: string, rows: Record<string, unknown>[]): Promise<{ error?: string }> {
  const feed = feedById(feedId);
  if (!UUID.test(orgId) || !feed) return { error: "Unknown data feed." };
  if (!Array.isArray(rows) || rows.length === 0) return { error: "That file has no rows." };
  if (rows.length > MAX_ROWS) return { error: `That file has ${rows.length.toLocaleString()} rows; the limit is ${MAX_ROWS.toLocaleString()}. Export a shorter date range.` };
  // Keep only this feed's columns, as short text or numbers. Anything else in the file is dropped, never stored.
  const clean = rows.map((r) => {
    const o: Record<string, string | number> = {};
    for (const c of feed.columns) {
      const v = r?.[c.key];
      if (c.type === "num") o[c.key] = typeof v === "number" && Number.isFinite(v) ? v : 0;
      else o[c.key] = String(v ?? "").slice(0, c.long ? 20000 : 300);
    }
    return o;
  });
  const required = feed.columns.filter((c) => !c.optional && c.type !== "num");
  const blank = clean.filter((r) => required.every((c) => r[c.key] === "")).length;
  if (blank === clean.length) return { error: "None of the rows have values in the required columns." };
  const supabase = await createClient();
  const { error } = await supabase.from("skill_datasets").insert({
    org_id: orgId, feed: feed.id, source: "upload", file_name: fileName.slice(0, 200), row_count: clean.length, rows: clean,
  });
  if (error) {
    if (error.code === "P0D01") return { error: "This is the demo brand, so it always uses the sample data." };
    return { error: "Couldn't save that file. Please try again." };
  }
  revalidatePath(`/app/${orgId}/skills`, "layout");
  return {};
}

export async function switchToSample(orgId: string, feedId: string): Promise<{ error?: string }> {
  if (!UUID.test(orgId) || !feedById(feedId)) return { error: "Unknown data feed." };
  const supabase = await createClient();
  const { error } = await supabase.from("skill_datasets").insert({ org_id: orgId, feed: feedId, source: "sample" });
  if (error) return { error: error.code === "P0D01" ? "The demo brand always uses the sample." : "Couldn't switch back. Please try again." };
  revalidatePath(`/app/${orgId}/skills`, "layout");
  return {};
}
