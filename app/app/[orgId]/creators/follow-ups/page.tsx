import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { AutoRefresh } from "../../products/import/[importId]/auto-refresh";
import { loadFollowUps } from "../follow-up-data";
import { FollowUpCard, type PairApproval } from "../follow-up-card";
import type { ContactRow, EmailSendRow } from "../send-options";

export const metadata = { title: "Follow-ups · Meravo" };

async function FollowUps({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, rows, { data: approvals }, { data: sentRows }, { data: contacts }, { data: settings }, { data: sends }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    loadFollowUps(supabase, orgId),
    supabase.from("creator_outreach_approvals").select("id, creator_id, product_id, message, created_at").eq("org_id", orgId).order("seq", { ascending: false }).limit(2000),
    supabase.from("creator_messages").select("approval_id").eq("org_id", orgId).not("approval_id", "is", null).limit(5000),
    supabase.from("creator_contacts").select("id, creator_id, channel, value, retired_at").eq("org_id", orgId).limit(5000),
    supabase.from("email_settings").select("enabled").eq("org_id", orgId).maybeSingle(),
    supabase.from("email_sends").select("id, approval_id, status, error, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(3000),
  ]);
  if (!org) notFound();
  const nowMs = Date.parse(new Date().toISOString());
  const sent = new Set((sentRows ?? []).map((m) => m.approval_id as string));
  const visible = rows.filter((r) => r.suggestion || r.drafts.some((d) => !d.dismissed_at));
  const working = rows.some((r) => r.drafts.some((d) => d.status === "pending" || d.status === "running"));
  const back = `/app/${orgId}/creators/follow-ups`;
  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="creators" />
      <p className="mt-4 text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">Affiliate operations</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Follow-ups</h1>
      <p className="page-summary">
        {visible.length === 0 ? "No follow-ups due right now" : <><strong>{visible.length} follow-up{visible.length === 1 ? "" : "s"}</strong> to write, approve or send</>}
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-3xl opacity-80">
          Suggested by real events: no reply after 5 days (one nudge, never more), a sample approved, delayed or delivered, a quiet spell after
          delivery (always optional for the creator), a new post, or strong sales. A creator&apos;s reply or an opt-out cancels what&apos;s pending.
          Meravo drafts; you approve and send every message. Writing one costs under a cent.
        </p>
      </details>
      {visible.length === 0 ? <p className="mt-6 text-sm opacity-80">Nothing to follow up right now.</p> : (
        <div className="mt-6 grid gap-3 lg:grid-cols-2">
          {visible.map((r) => (
            <FollowUpCard now={nowMs} key={`${r.creator_id}|${r.product_id}`} orgId={orgId} row={r} back={back} showCreator
              approvals={(approvals ?? []) as PairApproval[]} sent={sent}
              contacts={(contacts ?? []) as ContactRow[]} emailOn={!!settings?.enabled} sends={(sends ?? []) as EmailSendRow[]} />
          ))}
        </div>
      )}
    </>
  );
}

export default function FollowUpsPage(props: PageProps<"/app/[orgId]/creators/follow-ups">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading follow-ups…</p>}>
        <FollowUps params={props.params} />
      </Suspense>
    </main>
  );
}
