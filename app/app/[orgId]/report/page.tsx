import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount } from "@/lib/agency/load";
import { CopyLink } from "@/components/copy-link";
import { Status } from "@/components/status";
import { ReportView } from "@/components/agency/report-view";
import { NeedsData, SetupNeeded } from "@/components/agency/shared";
import { buildClientReport } from "./build";
import { freezeReport, turnOffReport } from "./actions";

export const metadata = { title: "Client report · Meravo" };

async function Report({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ error?: string; made?: string }> }) {
  const { orgId } = await params;
  const { error, made } = await searchParams;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const acct = await loadAccount(supabase, org, { headlines: true });
  const own = acct.real.has("channel_daily");
  const body = own || org.is_demo ? buildClientReport(acct) : null;
  const { data: sent } = await supabase.from("client_reports").select("id, week_to, token, created_at, expires_at, revoked_at, open_count").eq("org_id", orgId).order("created_at", { ascending: false }).limit(20);
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Client report</h1>
      <p className="page-summary">{body ? <>The week to <strong>{body.week.to}</strong> for {org.name}{org.is_demo ? " (sample numbers)" : ""}</> : <>Nothing to report on for {org.name} yet</>}</p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-2xl opacity-80">This is what the client sees. “Freeze and make a link” saves the report exactly as it is now and gives you a private link that opens without a login for 30 days. A frozen report never changes, and you can turn its link off.</p>
      </details>
      {!acct.ready && <SetupNeeded />}
      {error && <p role="alert" className="mt-4 text-sm" style={{ color: "var(--urgent, #b42318)" }}>{error}</p>}
      {made && <p role="status" className="mt-4 text-sm">Frozen. The link is the first one in the list below.</p>}
      {!body && <NeedsData orgId={orgId} what="Spend by channel, by day" />}
      {body && (
        <section className="mt-8 rounded-xl p-6" style={{ background: "var(--well)" }}>
          <ReportView brand={org.name} body={body} />
        </section>
      )}
      {body && own && !org.is_demo && <form action={freezeReport.bind(null, orgId)} className="mt-4"><button className="primary-button">Freeze and make a link</button></form>}
      {(sent ?? []).length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Links you&apos;ve made</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {(sent ?? []).map((r) => {
              const live = !r.revoked_at && String(r.expires_at).slice(0, 10) > acct.today;
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span>Week to {r.week_to}</span>
                  <Status tone={live ? "good" : "neutral"}>{r.revoked_at ? "Turned off" : live ? `Live until ${String(r.expires_at).slice(0, 10)}` : "Expired"}</Status>
                  <span style={{ color: "var(--muted)" }}>opened {r.open_count} time{r.open_count === 1 ? "" : "s"}</span>
                  {live && <CopyLink path={`/r/${r.token}`} />}
                  {live && <form action={turnOffReport.bind(null, orgId, r.id)}><button className="underline">Turn off</button></form>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

export default function Page(props: { params: Promise<{ orgId: string }>; searchParams: Promise<{ error?: string; made?: string }> }) {
  return (
    <main className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Building the report…</p>}>
        <Report {...props} />
      </Suspense>
    </main>
  );
}
