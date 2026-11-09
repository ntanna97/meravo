import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { CLOSED, EXCEPTIONS } from "@/lib/creators/samples";
import { bulkSampleUpdate } from "../crm-actions";
import { SampleCard, type SampleEventRow, type SampleRow } from "../sample-card";
import { shopifyOrders, stockByProduct } from "../stock";

export const metadata = { title: "Samples · Meravo" };

async function Samples({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const [{ data: org }, { data: rows }, { data: events }, { data: creators }, { data: products }, { data: role }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    supabase.from("sample_requests").select("id, creator_id, product_id, campaign_id, path, sku, quantity, product_cost_usd, shipping_cost_usd, fulfillment_owner, note, status, source_system, external_order_id, created_at, updated_at").eq("org_id", orgId).order("updated_at", { ascending: false }).limit(300),
    supabase.from("sample_events").select("sample_id, from_status, status, note, external_order_id, tracking_ref, created_at").eq("org_id", orgId).order("seq", { ascending: false }).limit(1500),
    supabase.from("brand_creators").select("id, handle").eq("org_id", orgId).limit(2000),
    supabase.from("products").select("id, name").eq("org_id", orgId).limit(500),
    supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
  ]);
  if (!org) notFound();
  const samples = (rows ?? []) as SampleRow[];
  const [stock, shop] = await Promise.all([stockByProduct(supabase, orgId), shopifyOrders(supabase, orgId)]);
  const handle = new Map((creators ?? []).map((c) => [c.id as string, c.handle as string]));
  const product = new Map((products ?? []).map((p) => [p.id as string, p.name as string]));
  const groups = [
    { key: "approve", title: "Waiting for approval", list: samples.filter((s) => s.status === "awaiting_approval") },
    { key: "problems", title: "Problems", list: samples.filter((s) => EXCEPTIONS.includes(s.status) && !CLOSED.includes(s.status)) },
    { key: "moving", title: "On the way", list: samples.filter((s) => ["approved", "order_created", "processing", "shipped"].includes(s.status)) },
    { key: "done", title: "Finished", list: samples.filter((s) => CLOSED.includes(s.status)) },
  ];
  const cost = samples.filter((s) => !["rejected", "cancelled", "duplicate", "awaiting_approval", "approval_expired"].includes(s.status))
    .reduce((a, s) => a + Number(s.product_cost_usd) + Number(s.shipping_cost_usd), 0);
  const back = `/app/${orgId}/creators/samples`;
  const n = (k: string) => Number(sp[k] ?? 0);

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="creators" />
      <p className="mt-4 text-sm opacity-80"><Link href={`/app/${orgId}/creators`} className="underline">Affiliate operations</Link></p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Samples</h1>
      <p className="page-summary">
        <strong>{groups[0].list.length} waiting for approval</strong> · {groups[2].list.length} on the way · {groups[1].list.length} with problems · ${cost.toFixed(2)} committed
      </p>
      <details className="mt-2 text-sm">
        <summary className="text-sm underline">How this works</summary>
        <p className="mt-2 max-w-3xl opacity-80">
          TikTok Shop samples are ordered and shipped by TikTok; gifted samples by your own store or warehouse.
          Meravo keeps the order ID and status, never the address.
        </p>
      </details>
      {sp.applied !== undefined && (
        <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">
          Updated {n("applied")} sample(s). {n("unchanged")} already up to date. {n("unknown")} order ID(s) not found. {n("refused")} move(s) not allowed. {n("bad")} line(s) couldn&apos;t be read.
        </p>
      )}

      <details className="mt-6 rounded-xl border border-current/15 p-4">
        <summary className="cursor-pointer font-medium">Paste a status report</summary>
        <p className="mt-2 text-sm opacity-80">One line per order: <code>order ID, status</code> (optionally a note). Works with statuses like &ldquo;In transit&rdquo;, &ldquo;Awaiting shipment&rdquo;, &ldquo;Delivered&rdquo;, &ldquo;Delayed&rdquo;. Moves that don&apos;t make sense are skipped, not forced.</p>
        <ActionForm action={bulkSampleUpdate.bind(null, orgId)} className="mt-3 space-y-2 text-sm">
          <textarea name="report" rows={6} required placeholder={"577120001, In transit\n577120002, Delivered"} className={inputClass} />
          <button className="secondary-button">Apply updates</button>
        </ActionForm>
      </details>

      {samples.length === 0 && <p className="mt-6 text-sm opacity-80">No samples yet. Request one from a creator&apos;s page (Products & samples tab).</p>}
      {groups.filter((g) => g.list.length).map((g) => (
        <section key={g.key} className="mt-8">
          <h2 className="text-lg font-semibold">{g.title} <span className="font-normal opacity-75">({g.list.length})</span></h2>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            {g.list.map((s) => (
              <SampleCard key={s.id} orgId={orgId} sample={s} stock={stock.get(s.product_id) ?? null} shopify={{ connected: shop.connected, order: shop.bySample.get(s.id) ?? null, emails: shop.emailsByCreator.get(s.creator_id) ?? [] }} isOwner={role?.role === "owner"} back={back}
                title={`@${handle.get(s.creator_id) ?? "creator"} · ${product.get(s.product_id) ?? "product"}`}
                events={((events ?? []) as SampleEventRow[]).filter((e) => e.sample_id === s.id).reverse()} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export default function SamplesPage(props: PageProps<"/app/[orgId]/creators/samples">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading samples…</p>}>
        <Samples params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
