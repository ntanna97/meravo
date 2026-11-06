import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Wordmark } from "@/components/identity";
import { decideAccount } from "./actions";

export const metadata = { title: "Account approvals · Meravo" };

type Row = { user_id: string; email: string | null; status: "pending" | "approved" | "declined"; requested_at: string; decided_at: string | null };
const when = (d: string) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function Approvals() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) notFound();
  const { data } = await supabase.from("account_approvals").select("user_id, email, status, requested_at, decided_at").order("requested_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  const pending = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending");

  return (
    <>
      <section className="mt-8 rounded-xl border border-current/15 px-5 py-4">
        <h2 className="text-lg font-semibold">Admin tools</h2>
        <p className="mt-1 text-sm opacity-70">The MMM model lab: synthetic brands, geo tests and the benchmark scorecard.</p>
        {/* /lab is a static page served by a rewrite, so use a plain link for a full page load */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/lab" className="primary-button mt-3 inline-block">Open the model lab</a>
      </section>
      <section className="mt-8">
        <h2 className="text-lg font-semibold">Waiting for you ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="mt-2 text-sm opacity-70">No one is waiting. New sign-ups appear here.</p>
        ) : (
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15">
            {pending.map((r) => (
              <li key={r.user_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-medium">{r.email ?? "No email"}</p>
                  <p className="text-sm opacity-70">Signed up {when(r.requested_at)}</p>
                </div>
                <div className="flex gap-2">
                  <form action={decideAccount.bind(null, r.user_id, true)}><button className="primary-button">Approve</button></form>
                  <form action={decideAccount.bind(null, r.user_id, false)}><button className="secondary-button">Decline</button></form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {decided.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Decided</h2>
          <ul className="mt-3 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {decided.map((r) => (
              <li key={r.user_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span>{r.email ?? "No email"}</span>
                <span className="flex items-center gap-3">
                  <span className={r.status === "approved" ? "text-emerald-800" : "text-amber-800"}>{r.status === "approved" ? "Approved" : "Declined"}{r.decided_at ? ` · ${when(r.decided_at)}` : ""}</span>
                  <form action={decideAccount.bind(null, r.user_id, r.status !== "approved")}>
                    <button className="text-sm underline">{r.status === "approved" ? "Revoke" : "Approve instead"}</button>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function AccessPage() {
  return (
    <main className="brand-picker">
      <Wordmark />
      <h1 className="text-3xl font-semibold tracking-tight">Account approvals</h1>
      <p className="mt-2 max-w-xl opacity-70">
        New sign-ups can explore the demo, but can&apos;t create or open a brand until you approve them here. Revoking blocks new
        brands; it doesn&apos;t remove someone from brands they already belong to.
      </p>
      <Suspense fallback={<p className="mt-6 opacity-70">Loading…</p>}>
        <Approvals />
      </Suspense>
      <p className="mt-10 text-sm"><Link href="/app" className="underline">← Back to your brands</Link></p>
    </main>
  );
}
