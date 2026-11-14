import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadAccount, loadOnboarding } from "@/lib/agency/load";
import { Status } from "@/components/status";
import { SetupNeeded } from "@/components/agency/shared";

export const metadata = { title: "Client onboarding · Meravo" };

async function Onboarding({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const acct = await loadAccount(supabase, org, { headlines: true });
  const ob = await loadOnboarding(supabase, org, acct);
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Client onboarding</h1>
      <p className="page-summary">
        <strong>{ob.done} of {ob.total}</strong> done for {org.name}{ob.next ? <> · next: {ob.next.label.toLowerCase()}</> : <> · this account is ready to run</>}
      </p>
      {!acct.ready && <SetupNeeded />}
      <ol className="mt-8 space-y-3">
        {ob.steps.map((s, i) => (
          <li key={s.key} className="flex flex-wrap items-center justify-between gap-4 rounded-xl p-4" style={{ background: "var(--well)" }}>
            <div className="min-w-0">
              <p className="font-semibold">{i + 1}. {s.label}</p>
              <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{s.why}</p>
            </div>
            <div className="flex items-center gap-4">
              <Status tone={s.done ? "good" : "warn"}>{s.done ? "Done" : "To do"}</Status>
              <Link href={s.href} className="secondary-button">{s.cta}</Link>
            </div>
          </li>
        ))}
      </ol>
      {acct.headlines.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">What the first audit found</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>The biggest finding from each check that runs on this client&apos;s own data.</p>
          <ul className="mt-3 space-y-2 text-sm">
            {acct.headlines.map((h) => (
              <li key={h.slug}>
                <Link href={`/app/${orgId}/skills/${h.slug}`} className="underline">{h.title}</Link>
                {h.impact ? <span style={{ color: "var(--muted)" }}> · {h.impact}</span> : null}
              </li>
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
      <Suspense fallback={<p className="opacity-70">Checking this client&apos;s setup…</p>}>
        <Onboarding {...props} />
      </Suspense>
    </main>
  );
}
