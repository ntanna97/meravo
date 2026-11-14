"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount } from "@/lib/agency/load";
import { buildClientReport } from "./build";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Freeze this week's report (rebuilt here from the client's own data) and make its private link. */
export async function freezeReport(orgId: string): Promise<void> {
  if (!UUID.test(orgId)) return;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org || org.is_demo) return;
  const acct = await loadAccount(supabase, org, { headlines: true });
  const body = acct.real.has("channel_daily") ? buildClientReport(acct) : null;
  if (!body) redirect(`/app/${orgId}/report?error=${encodeURIComponent("There's no spend data of the client's own to report on yet.")}`);
  const { error } = await supabase.from("client_reports").insert({ org_id: orgId, week_to: body.week.to, body });
  revalidatePath(`/app/${orgId}/report`);
  if (error) redirect(`/app/${orgId}/report?error=${encodeURIComponent("Couldn't save the report. Please try again.")}`);
  redirect(`/app/${orgId}/report?made=1`);
}

export async function turnOffReport(orgId: string, reportId: string): Promise<void> {
  if (!UUID.test(orgId) || !UUID.test(reportId)) return;
  const supabase = await createClient();
  await supabase.from("client_reports").update({ revoked_at: new Date().toISOString() }).eq("org_id", orgId).eq("id", reportId).is("revoked_at", null);
  revalidatePath(`/app/${orgId}/report`);
}
