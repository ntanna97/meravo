import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount } from "@/lib/agency/load";
import { currentBudgets, describe, platformName } from "@/lib/agency/changes";
import { proposeBudgets, proposeNegatives } from "@/lib/agency/propose";
import { Status } from "@/components/status";
import { STATE, SetupNeeded } from "@/components/agency/shared";
import { NewChangeForm } from "./new-change-form";
import { createProposed, saveGuardrails } from "./actions";

export const metadata = { title: "Changes · Meravo" };

async function Changes({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { orgId } = await params;
  const { error, saved } = await searchParams;
  const supabase = await createClient();
  const [{ data: org }, { data: auth }] = await Promise.all([supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle(), supabase.auth.getUser()]);
  if (!org) notFound();
  const { data: me } = auth.user ? await supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user.id).maybeSingle() : { data: null };
  const owner = me?.role === "owner";
  const acct = await loadAccount(supabase, org);
  const waiting = acct.sets.filter((s) => s.state === "to_approve").length, toApply = acct.sets.filter((s) => s.state === "to_apply").length;
  const mismatch = acct.sets.filter((s) => s.checks?.some((c) => c.state === "not_matching")).length;
  const proposals = org.is_demo ? [] : [
    { kind: "pacing" as const, platform: "google" as const, items: proposeBudgets(acct.data, "google", acct.guard.maxDailyPct), what: "Google Ads budgets heading off their month budget" },
    { kind: "pacing" as const, platform: "meta" as const, items: proposeBudgets(acct.data, "meta", acct.guard.maxDailyPct), what: "Meta campaigns heading off their month budget" },
    { kind: "negatives" as const, platform: "google" as const, items: proposeNegatives(acct.data), what: "Google searches that spent with no sales" },
  ].filter((p) => p.items.length);
  const budgets = { google: currentBudgets("google", acct.data), meta: currentBudgets("meta", acct.data), tiktok: [] };
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Changes</h1>
      <p className="page-summary">
        {acct.sets.length === 0 ? <>No changes proposed for {org.name} yet</> : <><strong>{waiting}</strong> waiting for approval · <strong>{toApply}</strong> approved and not yet applied{mismatch ? <> · <strong>{mismatch}</strong> not matching the ad account</> : null}</>}
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-2xl opacity-80">Every change to this client&apos;s ad accounts starts here as a proposal. An owner approves it, Meravo locks it and gives you a file for the ad platform&apos;s own bulk tool, you import the file, and the next report shows whether it landed. Meravo doesn&apos;t change the ad account itself. Nothing here can be edited or deleted afterwards.</p>
      </details>
      {!acct.ready && <SetupNeeded />}
      {error && <p role="alert" className="mt-4 text-sm" style={{ color: "var(--urgent, #b42318)" }}>{error}</p>}

      {proposals.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Ready to propose</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>From the checks, on this client&apos;s own numbers. Creating one only proposes it; an owner still approves.</p>
          <ul className="mt-3 space-y-3">
            {proposals.map((p) => (
              <li key={`${p.kind}-${p.platform}`} className="flex flex-wrap items-center justify-between gap-4 rounded-xl p-4" style={{ background: "var(--well)" }}>
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">{p.items.length} change{p.items.length === 1 ? "" : "s"}: {p.what}</p>
                  <p className="mt-1" style={{ color: "var(--muted)" }}>{p.items.slice(0, 2).map(describe).join(" · ")}{p.items.length > 2 ? ` · and ${p.items.length - 2} more` : ""}</p>
                </div>
                <form action={createProposed.bind(null, orgId, p.kind, p.platform)}><button className="secondary-button">Create this change set</button></form>
              </li>
            ))}
          </ul>
        </section>
      )}

      {acct.sets.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Change sets</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="opacity-60"><tr><th className="py-1 text-left font-medium">Name</th><th className="text-left font-medium">Platform</th><th className="font-medium">Changes</th><th className="text-left font-medium">Proposed</th><th className="text-left font-medium">Status</th></tr></thead>
              <tbody>
                {acct.sets.map((s) => {
                  const bad = s.checks?.some((c) => c.state === "not_matching");
                  return (
                    <tr key={s.id} className="border-t border-current/10">
                      <td className="py-2 text-left"><Link href={`/app/${orgId}/changes/${s.id}`} className="underline">{s.title}</Link></td>
                      <td className="text-left">{platformName(s.platform)}</td><td>{s.items.length}</td><td className="text-left">{s.createdAt.slice(0, 10)}</td>
                      <td className="text-left"><Status tone={bad ? "urgent" : STATE[s.state].tone}>{bad ? "Applied, not matching" : STATE[s.state].word}</Status></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!org.is_demo && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Propose changes by hand</h2>
          <NewChangeForm orgId={orgId} maxDailyPct={acct.guard.maxDailyPct} budgets={budgets} />
        </section>
      )}

      <section id="guardrails" className="mt-12 max-w-2xl scroll-mt-24">
        <h2 className="text-lg font-semibold">Guardrails for {org.name}</h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Checked before any change set can be approved, here and again in the database. {acct.guard.saved ? "" : "These are the defaults until an owner saves them."}</p>
        {saved && <p role="status" className="mt-2 text-sm">Guardrails saved.</p>}
        {owner && !org.is_demo ? (
          <form action={saveGuardrails.bind(null, orgId)} className="mt-3 space-y-3">
            <label className="block text-sm font-medium">The most a campaign&apos;s daily budget may move in one day (%)
              <input name="max_daily_change_pct" type="number" min={1} max={100} defaultValue={acct.guard.maxDailyPct} className="mt-1 block w-28 rounded-lg border border-current/20 bg-transparent px-3 py-2" />
            </label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="client_signoff" defaultChecked={acct.guard.clientSignoff} /> The client signs off every change set (the approver records who said yes)</label>
            <button className="secondary-button">Save guardrails</button>
          </form>
        ) : (
          <p className="mt-3 text-sm">Daily budget limit: <strong>{acct.guard.maxDailyPct}%</strong> · Client sign-off: <strong>{acct.guard.clientSignoff ? "required" : "not required"}</strong>. Only an owner can change these.</p>
        )}
      </section>
    </>
  );
}

export default function Page(props: { params: Promise<{ orgId: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  return (
    <main className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading changes…</p>}>
        <Changes {...props} />
      </Suspense>
    </main>
  );
}
