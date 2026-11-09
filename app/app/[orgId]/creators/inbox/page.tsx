import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { Status } from "@/components/status";
import { INTENTS, type Intent } from "@/lib/creators/inbox";

export const metadata = { title: "Creator inbox · Meravo" };
const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
const one = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

async function Inbox({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: msgs }, { data: sugs }, { data: outs }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    supabase.from("creator_messages").select("id, creator_id, product_id, body, sent_at, brand_creators(handle), products(name)").eq("org_id", orgId).eq("direction", "in").order("seq", { ascending: false }).limit(200),
    supabase.from("reply_suggestions").select("message_id, status, intent, summary, needs_human").eq("org_id", orgId).order("created_at", { ascending: false }).limit(400),
    supabase.from("creator_messages").select("creator_id, product_id, sent_at").eq("org_id", orgId).eq("direction", "out").order("seq", { ascending: false }).limit(2000),
  ]);
  if (!org) notFound();
  const sugOf = new Map<string, { status: string; intent: Intent | null; summary: string | null; needs_human: boolean | null }>();
  for (const s of sugs ?? []) if (!sugOf.has(s.message_id)) sugOf.set(s.message_id, s);
  const lastOut = new Map<string, string>();
  for (const o of outs ?? []) { const k = `${o.creator_id}|${o.product_id}`; if (!lastOut.has(k)) lastOut.set(k, o.sent_at); }
  const rows = (msgs ?? []).map((m) => {
    const s = sugOf.get(m.id) ?? null;
    const answered = (lastOut.get(`${m.creator_id}|${m.product_id}`) ?? "") > m.sent_at;
    return { ...m, s, answered, rank: answered ? 3 : s?.needs_human ? 0 : s?.intent === "opt_out" ? 2 : 1 };
  }).sort((a, b) => a.rank - b.rank || b.sent_at.localeCompare(a.sent_at));

  const toAnswer = rows.filter((r) => !r.answered).length;
  const needPerson = rows.filter((r) => !r.answered && r.s?.needs_human).length;
  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="creators" />
      <p className="mt-4 text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">Affiliate operations</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Creator inbox</h1>
      <p className="page-summary">
        {rows.length === 0 ? "Creator replies you paste in land here" : <><strong>{needPerson} repl{needPerson === 1 ? "y needs" : "ies need"} a person</strong> · {toAnswer} to answer</>}
      </p>
      {rows.length === 0 ? <p className="mt-6 text-sm opacity-80">No replies yet. On a creator&apos;s page, open Conversation and paste their reply.</p> : (
        <ul className="mt-6 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/app/${orgId}/creators/people/${r.creator_id}?tab=conversation`} className="block px-4 py-3 hover:bg-current/5">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">@{one(r.brand_creators as unknown as { handle: string } | null)?.handle} <span className="font-normal opacity-75">· {one(r.products as unknown as { name: string } | null)?.name}</span></span>
                  <span className="flex items-center gap-2 text-xs">
                    {r.s?.needs_human && <Status tone="warn">Needs a person</Status>}
                    {r.s?.intent && <Status>{INTENTS[r.s.intent]}</Status>}
                    {r.answered ? <span className="opacity-75">Answered</span> : <span className="font-semibold">To answer</span>}
                    <span className="opacity-75">{when(r.sent_at)}</span>
                  </span>
                </span>
                <span className="mt-1 block truncate opacity-85">{r.s?.summary ?? r.body}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function InboxPage(props: PageProps<"/app/[orgId]/creators/inbox">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading inbox…</p>}>
        <Inbox params={props.params} />
      </Suspense>
    </main>
  );
}
