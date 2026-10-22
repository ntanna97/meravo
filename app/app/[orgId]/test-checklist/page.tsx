import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { CHECKS, stateOf, summary, type Group, type Row } from "@/lib/testkit/checklist";
import { KIT_FILES } from "@/lib/testkit/kit";

export const metadata = { title: "Test checklist · Meravo" };

const GROUPS: Group[] = ["Set up", "Public data", "Sales (test kit)", "Creators", "Skincare market"];
const BADGE = {
  pass: { text: "Works", cls: "bg-emerald-600 text-white" },
  fail: { text: "Failed", cls: "bg-red-600 text-white" },
  running: { text: "Running", cls: "bg-amber-400 text-amber-950" },
  todo: { text: "Not tried", cls: "bg-current/10" },
} as const;
const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }) : "");

async function Checklist({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: admin }] = await Promise.all([
    supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.rpc("is_platform_admin"),
  ]);
  if (!org || !admin) notFound();

  const results = await Promise.all(CHECKS.map(async (c) => {
    let q = supabase.from(c.table).select("*").order("created_at", { ascending: false }).limit(20);
    if (!c.shared) q = q.eq("org_id", orgId);
    for (const [k, v] of Object.entries(c.eq ?? {})) q = q.eq(k, v);
    for (const k of c.notNull ?? []) q = q.not(k, "is", null);
    const { data, error } = await q;
    return { c, s: error ? { state: "fail" as const, at: null, error: `Couldn't check: ${error.message}` } : stateOf(c, (data ?? []) as Row[]) };
  }));
  const sum = summary(results.map((r) => r.s));

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="today" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Test checklist</h1>
      <p className="mt-2 max-w-3xl text-sm opacity-80">
        Admin only. Every Meravo step, in order, with what the database says happened in <strong>{org.name}</strong>. Green = it worked at least once.
        Red = the latest try failed (the reason is shown). Costs are rough and come out of this brand&apos;s monthly caps.
      </p>
      <p className="mt-3 text-lg font-semibold">{sum.pass} of {sum.total} steps work{sum.fail ? ` · ${sum.fail} failing` : ""}</p>

      {!org.is_demo && (
        <section className="mt-6 rounded-xl border border-current/15 p-4">
          <h2 className="font-semibold">Test kit (made-up sales on real public videos)</h2>
          <p className="mt-1 text-xs opacity-70">Files in the exact TikTok export format. Every file name starts with TEST. Re-downloading gives the same file, so nothing double-counts.</p>
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {Object.entries(KIT_FILES).map(([k, f]) => (
              <li key={k} className="rounded-lg border border-current/15 p-3">
                <a href={`/app/${orgId}/test-kit/${k}`} className="font-medium underline" download>{f.label}</a>
                <span className="block text-xs opacity-70">Then: {f.upload}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {GROUPS.map((g) => (
        <section key={g} className="mt-8">
          <h2 className="text-lg font-semibold">{g}</h2>
          <ol className="mt-2 space-y-2">
            {results.filter((r) => r.c.group === g).map(({ c, s }) => (
              <li key={c.key} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-current/15 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.title}{c.costs && <span className="ml-2 text-xs font-normal opacity-60">{c.costs}</span>}</p>
                  <p className="text-xs opacity-75">{c.how}</p>
                  {s.error && <p className="mt-1 text-xs text-red-700">{s.error}</p>}
                </div>
                <div className="flex items-center gap-3">
                  {s.at && <span className="text-xs opacity-60">{when(s.at)}</span>}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[s.state].cls}`}>{BADGE[s.state].text}</span>
                  <Link href={`/app/${orgId}/${c.path}`} className="text-xs underline">Open</Link>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}

export default function TestChecklistPage(props: PageProps<"/app/[orgId]/test-checklist">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Checking every step…</p>}>
        <Checklist params={props.params} />
      </Suspense>
    </main>
  );
}
