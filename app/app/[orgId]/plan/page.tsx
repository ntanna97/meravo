import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount } from "@/lib/agency/load";
import { recentSpend } from "@/lib/agency/plan";
import { Figures } from "@/components/figures";
import { Status } from "@/components/status";
import { NeedsData, SetupNeeded, pctOf, usd } from "@/components/agency/shared";
import { PlanForm } from "./plan-form";
import { approvePlan } from "./actions";

export const metadata = { title: "Media plan · Meravo" };
const monthName = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

async function Plan({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: auth }] = await Promise.all([supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle(), supabase.auth.getUser()]);
  if (!org) notFound();
  const { data: me } = auth.user ? await supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user.id).maybeSingle() : { data: null };
  const owner = me?.role === "owner";
  const acct = await loadAccount(supabase, org);
  const { plan, draft, pace } = acct;
  const daily = acct.data.channel_daily ?? [];
  const recent = recentSpend(daily, 30);
  const base = draft ?? plan;
  const tone = (s: string) => (s === "on" ? "good" : s === "no_data" ? "neutral" : "warn");
  const word = (s: string) => (s === "on" ? "On plan" : s === "over" ? "Heading over" : s === "under" ? "Heading under" : "No spend yet");
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Media plan</h1>
      <p className="page-summary">
        {plan
          ? pace?.pace != null
            ? <><strong>{monthName(acct.month)}</strong> is heading for <strong>{usd(pace.projected)}</strong> against a <strong>{usd(plan.total)}</strong> plan ({pctOf(pace.pace)})</>
            : <><strong>{monthName(acct.month)}</strong> has an approved plan of <strong>{usd(plan.total)}</strong> · no spend data for this month yet</>
          : <>No approved plan for <strong>{monthName(acct.month)}</strong> yet</>}
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-2xl opacity-80">The plan is the month&apos;s budget by channel plus the targets. Every save makes a new version and keeps the old ones. An owner approves a version, and from then on pacing and every budget change are judged against it. The running rate is the last 7 days of spend.</p>
      </details>
      {!acct.ready && <SetupNeeded />}

      {plan && pace && (
        <section className="mt-8">
          <Figures items={[
            { label: "Spent so far", value: usd(pace.mtd), hint: pace.lastDate ? `to ${pace.lastDate}` : "no data this month" },
            { label: "Heading for", value: pace.lastDate ? usd(pace.projected) : "–", hint: `plan ${usd(plan.total)}`, tone: pace.pace != null && (pace.pace > 1.05 || pace.pace < 0.9) ? "bad" : undefined },
            { label: "Days left", value: String(pace.remaining), hint: `day ${pace.elapsed} of ${pace.daysInMonth}` },
            ...(plan.targetRoas ? [{ label: "ROAS target", value: `${plan.targetRoas}×` }] : []),
            ...(plan.targetMer ? [{ label: "MER target", value: `${plan.targetMer}×` }] : []),
          ]} />
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead className="opacity-60"><tr><th className="py-1 text-left font-medium">Channel</th><th className="font-medium">Plan</th><th className="font-medium">Spent</th><th className="font-medium">Now / day</th><th className="font-medium">Heading for</th><th className="font-medium">To land on plan / day</th><th className="text-left font-medium">Status</th></tr></thead>
              <tbody>
                {pace.rows.map((r) => (
                  <tr key={r.channel} className="border-t border-current/10">
                    <td className="py-2 text-left">{r.channel}</td><td>{usd(r.budget)}</td><td>{usd(r.mtd)}</td><td>{r.status === "no_data" ? "–" : usd(r.rate)}</td>
                    <td>{r.status === "no_data" ? "–" : `${usd(r.projected)} (${pctOf(r.pace)})`}</td><td>{usd(r.needed)}</td>
                    <td className="text-left"><Status tone={tone(r.status)}>{word(r.status)}</Status></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pace.unplanned.length > 0 && <p className="mt-3 text-sm">Spending outside the plan this month: <strong>{pace.unplanned.join(", ")}</strong>. Add {pace.unplanned.length === 1 ? "it" : "them"} to the plan or pause {pace.unplanned.length === 1 ? "it" : "them"}.</p>}
        </section>
      )}
      {!acct.real.has("channel_daily") && !org.is_demo && <NeedsData orgId={orgId} what="Spend by channel, by day" ><p className="mt-2">You can still write and approve the plan now. Pacing starts when the spend arrives.</p></NeedsData>}

      {draft && (
        <section className="mt-10 rounded-xl p-5" style={{ background: "var(--well)" }}>
          <h2 className="text-lg font-semibold">Version {draft.version} is waiting for approval</h2>
          <p className="mt-1 text-sm">{usd(draft.total)} · {draft.channels.map((c) => `${c.channel} ${usd(c.budget)}`).join(" · ")}{draft.note ? ` · “${draft.note}”` : ""}</p>
          {owner
            ? <form action={approvePlan.bind(null, orgId, draft.id)} className="mt-3"><button className="primary-button">Approve version {draft.version}</button></form>
            : <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Only an owner of this client can approve a plan.</p>}
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-lg font-semibold">{base ? `Change the plan for ${monthName(acct.month)}` : `Write the plan for ${monthName(acct.month)}`}</h2>
        {org.is_demo
          ? <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>The demo brand can&apos;t save a plan.</p>
          : <PlanForm orgId={orgId} recent={recent} known={recent.map((r) => r.channel)}
              start={{ month: acct.month, total: base?.total ?? 0, channels: base?.channels ?? [], targetRoas: base?.targetRoas ?? null, targetCpa: base?.targetCpa ?? null, targetMer: base?.targetMer ?? null }} />}
      </section>

      {acct.planRows.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Versions this month</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {acct.planRows.map((p) => (
              <li key={p.id}>Version {p.version} · {usd(p.total)} · saved {p.createdAt.slice(0, 10)} · <Status tone={p.approved ? "good" : "neutral"}>{p.approved ? (p.id === plan?.id ? "Approved, in use" : "Approved earlier") : "Not approved"}</Status>{p.note ? ` · “${p.note}”` : ""}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function Page(props: { params: Promise<{ orgId: string }> }) {
  return (
    <main className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading the plan…</p>}>
        <Plan {...props} />
      </Suspense>
    </main>
  );
}
