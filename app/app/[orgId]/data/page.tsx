import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { Status } from "@/components/status";
import { DATA_KINDS, missingData, type DataKind } from "@/lib/data/detect";
import { DataDrop } from "./data-drop";
import { AdReports } from "./ad-reports";
import { feedStatesWithMeravo } from "@/lib/skills/load";

export const metadata = { title: "Your data · Meravo" };

async function DataPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: products }, { data: imports }, { data: uploads }, { data: tests }] = await Promise.all([
    supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("products").select("id, unit_cost_cents").eq("org_id", orgId).limit(2000),
    supabase.from("product_imports").select("id").eq("org_id", orgId).eq("status", "completed").limit(1),
    supabase.from("commerce_uploads").select("kind, file_name, status, saved_rows, period_start, period_end, created_at")
      .eq("org_id", orgId).order("created_at", { ascending: false }).limit(30),
    supabase.from("experiments").select("id, code, status").eq("org_id", orgId).in("status", ["approved", "running", "completed"]),
  ]);
  if (!org) notFound();
  const states = await feedStatesWithMeravo(supabase, { id: orgId, name: org.name, is_demo: org.is_demo });

  const have: Partial<Record<DataKind, boolean>> = { products: (products?.length ?? 0) > 0 || (imports?.length ?? 0) > 0 };
  for (const u of uploads ?? []) if (u.status === "completed") have[u.kind as DataKind] = true;
  const noCost = (products ?? []).filter((p) => p.unit_cost_cents === null).length;
  const todo = missingData(have, noCost);
  const recent = (uploads ?? []).slice(0, 8);
  const kinds = Object.keys(DATA_KINDS) as DataKind[];
  const added = kinds.filter((k) => have[k]).length;

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="data" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Your data</h1>
      <p className="page-summary">
        <strong>{added} of {kinds.length}</strong> kinds of file added · drop every export at once and Meravo sorts them ·{" "}
        <Link href={`/app/${orgId}/connections`} className="underline">Connections</Link> fill themselves
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-3xl opacity-80">
          Meravo works out what each file is, fills in what it needs (like the dates of an Amazon report) and imports them in the right
          order. Shoppers&apos; names, emails and addresses never leave your browser.
        </p>
      </details>

      {org.is_demo ? (
        <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm opacity-80">The demo brand already has sample data, and uploads are switched off. Create your own brand to upload.</p>
      ) : (
        <DataDrop orgId={orgId} tests={(tests ?? []).map((t) => ({ id: t.id as string, code: String(t.code).toUpperCase(), status: t.status as string }))} />
      )}

      <section className="mt-8 grid gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-current/15 p-5 text-sm">
          <h2 className="text-lg font-semibold">{todo.length ? "Still missing" : "You've given Meravo everything it uses"}</h2>
          {todo.length > 0 && <ul className="mt-3 space-y-2">{todo.map((t) => <li key={t.key}>○ {t.text}</li>)}</ul>}
          <h3 className="mt-5 font-medium">Sales, products and TikTok files</h3>
          <ul className="mt-2 space-y-1 opacity-80">
            {(Object.keys(DATA_KINDS) as DataKind[]).map((k) => (
              <li key={k}><Status tone={have[k] ? "good" : "neutral"} className="mr-2">{have[k] ? "Added" : "Missing"}</Status><span className="font-medium">{DATA_KINDS[k].label}</span>: {DATA_KINDS[k].where}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-current/15 p-5 text-sm">
          <h2 className="text-lg font-semibold">Recent uploads</h2>
          {recent.length === 0 ? <p className="mt-3 opacity-70">Nothing yet.</p> : (
            <ul className="mt-3 divide-y divide-current/10">
              {recent.map((u, i) => (
                <li key={i} className="py-2">
                  <span className="font-medium">{DATA_KINDS[u.kind as DataKind]?.label ?? u.kind}</span> · {u.file_name}
                  <span className="block text-xs opacity-60">
                    {u.status === "completed" ? `${u.saved_rows} rows saved` : u.status}{u.period_start ? ` · ${u.period_start} to ${u.period_end}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs opacity-60">
            See the results on <Link className="underline" href={`/app/${orgId}/launch/priority`}>SKU priority</Link>,{" "}
            <Link className="underline" href={`/app/${orgId}/economics`}>Economics</Link> and{" "}
            <Link className="underline" href={`/app/${orgId}/briefs`}>Weekly briefs</Link>.
          </p>
        </div>
      </section>

      <AdReports orgId={orgId} demo={Boolean(org.is_demo)} states={states} />
    </>
  );
}

export default function Page(props: PageProps<"/app/[orgId]/data">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <DataPage params={props.params} />
      </Suspense>
    </main>
  );
}
