"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount } from "@/lib/agency/load";
import { cleanItems, guardItems, type ChangeItem, type Platform } from "@/lib/agency/changes";
import { planRoom } from "@/lib/agency/plan";
import { proposeBudgets, proposeNegatives } from "@/lib/agency/propose";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLATFORM = new Set(["google", "meta", "tiktok"]);
const fail = (code?: string, message?: string) =>
  code === "P0D01" ? "This is the demo brand, so nothing can be saved."
  : code === "42501" ? "Only an owner of this client can do that."
  : code === "23505" ? "That was already done."
  : code === "23514" ? (message && message.length < 200 ? message : "The database refused that change.")
  : "Couldn't save. Please try again.";

async function org(orgId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  return { supabase, org: data };
}

async function insertSet(orgId: string, platform: Platform, title: string, note: string, source: string, raw: unknown): Promise<{ error?: string; id?: string }> {
  const { items, errors } = cleanItems(raw);
  if (errors.length) return { error: errors.slice(0, 4).join(" ") };
  const supabase = await createClient();
  const { data, error } = await supabase.from("change_sets").insert({ org_id: orgId, platform, title: title.trim().slice(0, 120), note: note.trim().slice(0, 1000) || null, source, items }).select("id").single();
  if (error) return { error: fail(error.code, error.message) };
  revalidatePath(`/app/${orgId}`, "layout");
  return { id: data.id };
}

/** A change set typed by a person. */
export async function createChangeSet(orgId: string, platform: string, title: string, note: string, items: unknown): Promise<{ error?: string; id?: string }> {
  if (!UUID.test(orgId) || !PLATFORM.has(platform)) return { error: "Unknown client or platform." };
  if (!title.trim()) return { error: "Give the change set a name, e.g. “Week 46 budget moves”." };
  return insertSet(orgId, platform as Platform, title, note, "manual", items);
}

/** A change set built from Meravo's own checks. The proposal is recomputed here, on the client's own data, never taken from the browser. */
export async function createProposed(orgId: string, kind: "pacing" | "negatives", platform: Platform): Promise<void> {
  if (!UUID.test(orgId) || !PLATFORM.has(platform)) return;
  const { supabase, org: o } = await org(orgId);
  if (!o || o.is_demo) return;
  const acct = await loadAccount(supabase, o);
  const items: ChangeItem[] = kind === "pacing" ? proposeBudgets(acct.data, platform, acct.guard.maxDailyPct) : platform === "google" ? proposeNegatives(acct.data) : [];
  if (!items.length) return;
  const r = await insertSet(orgId, platform, kind === "pacing" ? `Budget moves to land on the month (${acct.today})` : `Negative keywords for wasted searches (${acct.today})`,
    kind === "pacing" ? "From the pacing check: one safe step towards the daily budget that lands each campaign on its month budget." : "From the wasted spend check: search terms that spent with no sales.", kind, items);
  if (r.id) redirect(`/app/${orgId}/changes/${r.id}`);
}

/** Approve or reject. The guardrails are checked here for a clear message, and again by the database. */
export async function decideChangeSet(orgId: string, setId: string, decision: "approve" | "reject", form: FormData): Promise<void> {
  if (!UUID.test(orgId) || !UUID.test(setId)) return;
  const to = (msg: string) => redirect(`/app/${orgId}/changes/${setId}?error=${encodeURIComponent(msg)}`);
  const { supabase, org: o } = await org(orgId);
  if (!o) return;
  const acct = await loadAccount(supabase, o);
  const set = acct.sets.find((s) => s.id === setId);
  if (!set) return;
  if (set.decision) return to("This change set was already decided.");
  const clientOk = String(form.get("client_ok_by") ?? "").trim().slice(0, 120);
  if (decision === "approve") {
    const room = planRoom(set.platform, acct.pace);
    const problems = guardItems(set.items, { platform: set.platform, maxDailyPct: acct.guard.maxDailyPct, daysLeft: room?.daysLeft, room: room?.room });
    if (problems.length) return to(problems[0].text);
    if (acct.guard.clientSignoff && !clientOk) return to("This client signs off every change. Type who at the client said yes.");
  }
  const { error } = await supabase.from("change_set_decisions").insert({ org_id: orgId, set_id: setId, decision, note: String(form.get("note") ?? "").trim().slice(0, 1000) || null, client_ok_by: clientOk || null });
  revalidatePath(`/app/${orgId}`, "layout");
  if (error) return to(fail(error.code, error.message));
  redirect(`/app/${orgId}/changes/${setId}`);
}

export async function markApplied(orgId: string, setId: string): Promise<void> {
  if (!UUID.test(orgId) || !UUID.test(setId)) return;
  const supabase = await createClient();
  const { error } = await supabase.from("change_set_events").insert({ org_id: orgId, set_id: setId, kind: "applied" });
  revalidatePath(`/app/${orgId}`, "layout");
  if (error) redirect(`/app/${orgId}/changes/${setId}?error=${encodeURIComponent(fail(error.code, error.message))}`);
}

export async function saveGuardrails(orgId: string, form: FormData): Promise<void> {
  if (!UUID.test(orgId)) return;
  const pct = Math.round(Number(form.get("max_daily_change_pct")));
  const back = (msg: string) => redirect(`/app/${orgId}/changes?error=${encodeURIComponent(msg)}#guardrails`);
  if (!(pct >= 1 && pct <= 100)) return back("The daily limit must be between 1% and 100%.");
  const supabase = await createClient();
  const { error } = await supabase.from("client_settings").insert({ org_id: orgId, max_daily_change_pct: pct, client_signoff: form.get("client_signoff") === "on" });
  revalidatePath(`/app/${orgId}`, "layout");
  if (error) return back(fail(error.code, error.message));
  redirect(`/app/${orgId}/changes?saved=1#guardrails`);
}
