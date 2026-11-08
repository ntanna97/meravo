import type { SupabaseClient } from "@supabase/supabase-js";
import { feedById, normalize } from "./feeds";
import { sampleData } from "./sample";
import type { Data } from "./registry";

import { pickStates, type DbRow, type Stored } from "./pick.ts";
export { isReal, providerNames, type FeedSource, type FeedState } from "./pick.ts";

/** Newest choice per feed for this brand (no row data). */
export async function feedStates(supabase: SupabaseClient, orgId: string): Promise<Map<string, Stored>> {
  let res = await supabase
    .from("skill_datasets")
    .select("id, feed, source, provider, file_name, row_count, created_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(1000);
  // Before the ad-connections migration the provider column doesn't exist yet: read without it.
  if (res.error && /42703|PGRST204/.test(res.error.code ?? "")) {
    res = await supabase.from("skill_datasets").select("id, feed, source, file_name, row_count, created_at").eq("org_id", orgId)
      .order("created_at", { ascending: false }).limit(1000) as typeof res;
  }
  // Before the skill_datasets migration is applied the table doesn't exist: run everything on the sample.
  if (res.error && !/PGRST205|42P01/.test(res.error.code ?? "")) throw new Error("Could not load data feeds");
  return pickStates(((res.data ?? []) as DbRow[]).map((r) => ({ ...r, provider: r.provider ?? null })));
}

export const stateOf = (states: Map<string, Stored>, feed: string): Stored =>
  states.get(feed) ?? { id: null, ids: [], feed, source: "sample", fileName: null, rows: 0, at: null, providers: [] };

/** The data a skill runs on: the brand's upload or synced platform reports per feed, else the synthetic sample. */
export async function loadSkillData(supabase: SupabaseClient, org: { id: string; name: string }, feeds: string[]) {
  const states = await feedStates(supabase, org.id);
  const sample = sampleData(org.id, org.name);
  const data: Data = {};
  const used: Stored[] = [];
  const real = feeds.map((f) => stateOf(states, f)).filter((s) => s.source !== "sample");
  const rowsById = new Map<string, Record<string, unknown>[]>();
  const ids = real.flatMap((s) => s.ids);
  if (ids.length) {
    const { data: rows, error } = await supabase.from("skill_datasets").select("id, rows").in("id", ids);
    if (error) throw new Error("Could not load your data");
    for (const r of rows ?? []) rowsById.set(r.id, r.rows as Record<string, unknown>[]);
  }
  for (const f of feeds) {
    const st = stateOf(states, f);
    const def = feedById(f);
    const mine = st.source === "sample" ? null : st.ids.flatMap((id) => rowsById.get(id) ?? []);
    // Stored rows are keyed by our column keys already; normalize again to coerce types defensively.
    data[f] = mine && def ? normalize({ ...def, columns: def.columns.map((c) => ({ ...c, label: c.key, aliases: [] })) }, mine) : (sample[f] ?? []);
    used.push(st);
  }
  return { data, used };
}
