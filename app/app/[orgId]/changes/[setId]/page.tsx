import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount } from "@/lib/agency/load";
import { exportFile, guardItems, platformName, type ChangeItem, type CheckState } from "@/lib/agency/changes";
import { planRoom } from "@/lib/agency/plan";
import { Status, type Tone } from "@/components/status";
import { STATE, usd } from "@/components/agency/shared";
import { decideChangeSet, markApplied } from "../actions";

export const metadata = { title: "Change set · Meravo" };
const CHECK: Record<CheckState, { word: string; tone: Tone }> = {
  confirmed: { word: "Confirmed", tone: "good" }, not_matching: { word: "Not matching", tone: "urgent" }, waiting: { word: "Waiting for the next report", tone: "neutral" }, cannot_check: { word: "Check by hand", tone: "info" },
};
const what = (it: ChangeItem) => it.kind === "budget" ? `Daily budget ${usd(it.from)} → ${usd(it.to)} (${it.to > it.from ? "+" : "−"}${it.from > 0 ? Math.round((Math.abs(it.to - it.from) / it.from) * 100) : 100}%)` : it.kind === "status" ? (it.to === "paused" ? "Pause" : "Resume") : `Add negative keyword “${it.keyword}” (${it.match})`;

async function ChangeSet({ params, searchParams }: { params: Promise<{ orgId: string; setId: string }>; searchParams: Promise<{ error?: string }> }) {
  const { orgId, setId } = await params;
  const { error } = await searchParams;
  const supabase = await createClient();
  const [{ data: org }, { data: auth }] = await Promise.all([supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle(), supabase.auth.getUser()]);
  if (!org) notFound();
  const { data: me } = auth.user ? await supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user.id).maybeSingle() : { data: null };
  const owner = me?.role === "owner";
  const acct = await loadAccount(supabase, org);
  const set = acct.sets.find((s) => s.id === setId);
  if (!set) notFound();
  const room = planRoom(set.platform, acct.pace);
  const problems = set.state === "to_approve" ? guardItems(set.items, { platform: set.platform, maxDailyPct: acct.guard.maxDailyPct, daysLeft: room?.daysLeft, room: room?.room }) : [];
  const file = exportFile(set.platform, set.title, set.items);
  const bad = set.checks?.some((c) => c.state === "not_matching");
  return (
    <>
      <p className="text-sm"><Link href={`/app/${orgId}/changes`} className="underline">All changes</Link></p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{set.title}</h1>
      <p className="page-summary">
        <strong>{set.items.length}</strong> change{set.items.length === 1 ? "" : "s"} to <strong>{platformName(set.platform)}</strong> for {org.name} · <Status tone={bad ? "urgent" : STATE[set.state].tone}>{bad ? "Applied, not matching" : STATE[set.state].word}</Status>
      </p>
      {set.note && <p className="mt-2 max-w-2xl text-sm">{set.note}</p>}
      {error && <p role="alert" className="mt-4 rounded-xl p-4 text-sm" style={{ background: "var(--well)", color: "var(--urgent, #b42318)" }}>{error}</p>}

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="opacity-60"><tr><th className="py-1 text-left font-medium">Campaign</th><th className="text-left font-medium">Change</th>{set.checks && <th className="text-left font-medium">In the ad account</th>}</tr></thead>
          <tbody>
            {set.items.map((it, i) => (
              <tr key={i} className="border-t border-current/10 align-top">
                <td className="py-2 text-left">{it.campaign}</td>
                <td className="text-left">{what(it)}{problems.filter((p) => p.index === i).map((p, j) => <span key={j} className="mt-1 block" style={{ color: "var(--urgent, #b42318)" }}>{p.text}</span>)}</td>
                {set.checks && <td className="text-left"><Status tone={CHECK[set.checks[i].state].tone}>{CHECK[set.checks[i].state].word}</Status><span className="block" style={{ color: "var(--muted)" }}>{set.checks[i].text}</span></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problems.filter((p) => p.index === -1).map((p, i) => <p key={i} className="mt-3 text-sm" style={{ color: "var(--urgent, #b42318)" }}>{p.text}</p>)}

      {set.state === "to_approve" && (
        <section className="mt-8 max-w-2xl rounded-xl p-5" style={{ background: "var(--well)" }}>
          <h2 className="text-lg font-semibold">Decision</h2>
          <p className="mt-1 text-sm">
            Limit for this client: {acct.guard.maxDailyPct}% per campaign per day.{" "}
            {room ? <>The media plan has {usd(Math.max(0, room.room))} left for {platformName(set.platform)} this month.</> : <>The media plan can&apos;t be checked for {platformName(set.platform)} (no approved plan line or no spend data), so the month ceiling is on you.</>}
          </p>
          {problems.length > 0 ? (
            <p className="mt-3 text-sm"><strong>This can&apos;t be approved as it is.</strong> Reject it and propose a smaller step, or an owner can change the guardrails on the Changes page.</p>
          ) : null}
          {owner && !org.is_demo ? (
            <form className="mt-4 space-y-3">
              {acct.guard.clientSignoff && <label className="block text-sm font-medium">Who at the client said yes<input name="client_ok_by" maxLength={120} className="mt-1 block w-full rounded-lg border border-current/20 bg-transparent px-3 py-2" placeholder="Name, and how (email, call)" /></label>}
              <label className="block text-sm font-medium">Note (optional)<input name="note" maxLength={1000} className="mt-1 block w-full rounded-lg border border-current/20 bg-transparent px-3 py-2" /></label>
              <div className="flex flex-wrap gap-3">
                <button formAction={decideChangeSet.bind(null, orgId, setId, "approve")} className="primary-button" disabled={problems.length > 0}>Approve and lock</button>
                <button formAction={decideChangeSet.bind(null, orgId, setId, "reject")} className="secondary-button">Reject</button>
              </div>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Approving changes nothing in the ad account yet. It locks this list and unlocks the file. A decision can&apos;t be undone; to change your mind, propose a new set.</p>
            </form>
          ) : <p className="mt-3 text-sm" style={{ color: "var(--muted)" }}>Only an owner of this client can approve or reject.</p>}
        </section>
      )}

      {set.decision && (
        <p className="mt-6 text-sm" style={{ color: "var(--muted)" }}>
          {set.decision.decision === "approve" ? "Approved" : "Rejected"} on {set.decision.at.slice(0, 10)}{set.decision.clientOkBy ? ` · client sign-off: ${set.decision.clientOkBy}` : ""}{set.decision.note ? ` · “${set.decision.note}”` : ""}
          {set.decision.fingerprint ? <> · fingerprint <code>{set.decision.fingerprint.slice(0, 12)}</code></> : null}
        </p>
      )}

      {(set.state === "to_apply" || set.state === "applied") && (
        <section className="mt-8 max-w-2xl">
          <h2 className="text-lg font-semibold">{set.state === "applied" ? `Applied on ${set.appliedOn}` : "Apply it in the ad platform"}</h2>
          <p className="mt-1 text-sm">{file.note}</p>
          <p className="mt-3"><a href={`/app/${orgId}/changes/${setId}/file`} className="primary-button">Download {file.filename}</a>{set.exported ? <span className="ml-3 text-sm" style={{ color: "var(--muted)" }}>downloaded {set.exported} time{set.exported === 1 ? "" : "s"}</span> : null}</p>
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm">{file.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>The platform&apos;s import always shows a preview first. If a column shows as not recognised, stop and make the changes by hand from the table above: the platforms rename import columns from time to time.</p>
          {set.state === "to_apply" && <form action={markApplied.bind(null, orgId, setId)} className="mt-4"><button className="secondary-button">I applied it</button></form>}
          {set.state === "applied" && <p className="mt-4 text-sm">{bad ? "At least one change doesn't match the newest report. Fix it in the ad platform, or propose a new set." : "Each change is compared with every new report that arrives."}</p>}
        </section>
      )}
    </>
  );
}

export default function Page(props: { params: Promise<{ orgId: string; setId: string }>; searchParams: Promise<{ error?: string }> }) {
  return (
    <main className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading the change set…</p>}>
        <ChangeSet {...props} />
      </Suspense>
    </main>
  );
}
