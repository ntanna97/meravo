import type { SupabaseClient } from "@supabase/supabase-js";
import { feedById, normalize } from "./feeds";
import { sampleData } from "./sample";
import type { Data } from "./registry";

export type FeedState = {
  feed: string;
  source: "sample" | "upload";
  fileName: string | null;
  rows: number;
  at: string | null;
};

/** Newest choice per feed for this brand (no row data). Feeds never touched = sample. */
export async function feedStates(supabase: SupabaseClient, orgId: string): Promise<Map<string, FeedState & { id: string | null }>> {
  const { data, error } = await supabase
    .from("skill_datasets")
    .select("id, feed, source, file_name, row_count, created_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(500);
  // Before the skill_datasets migration is applied the table doesn't exist: run everything on the sample.
  if (error && !/PGRST205|42P01/.test(error.code ?? "")) throw new Error("Could not load data feeds");
  const out = new Map<string, FeedState & { id: string | null }>();
  for (const r of data ?? []) {
    if (out.has(r.feed)) continue;
    out.set(r.feed, { id: r.id, feed: r.feed, source: r.source, fileName: r.file_name, rows: r.row_count, at: r.created_at });
  }
  return out;
}

export const stateOf = (states: Map<string, FeedState & { id: string | null }>, feed: string): FeedState & { id: string | null } =>
  states.get(feed) ?? { id: null, feed, source: "sample", fileName: null, rows: 0, at: null };

/** The data a skill runs on: the brand's newest upload per feed, else the synthetic sample. */
export async function loadSkillData(supabase: SupabaseClient, org: { id: string; name: string }, feeds: string[]) {
  const states = await feedStates(supabase, org.id);
  const sample = sampleData(org.id, org.name);
  const data: Data = {};
  const used: (FeedState & { id: string | null })[] = [];
  const uploads = feeds.map((f) => stateOf(states, f)).filter((s) => s.source === "upload" && s.id);
  const rowsById = new Map<string, Record<string, unknown>[]>();
  if (uploads.length) {
    const { data: rows, error } = await supabase.from("skill_datasets").select("id, rows").in("id", uploads.map((u) => u.id!));
    if (error) throw new Error("Could not load uploaded data");
    for (const r of rows ?? []) rowsById.set(r.id, r.rows as Record<string, unknown>[]);
  }
  for (const f of feeds) {
    const st = stateOf(states, f);
    const def = feedById(f);
    const up = st.id ? rowsById.get(st.id) : undefined;
    // Uploaded rows are stored under our column keys already; normalize again to coerce types defensively.
    data[f] = st.source === "upload" && up && def ? normalize({ ...def, columns: def.columns.map((c) => ({ ...c, label: c.key, aliases: [] })) }, up) : (sample[f] ?? []);
    used.push(st);
  }
  return { data, used };
}
