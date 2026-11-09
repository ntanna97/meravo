import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { buttonClass } from "@/lib/ui";
import { DEFAULT_FEE_PCT, WEIGHTS } from "@/lib/sku/rank";
import { loadListingState, loadRanking } from "@/lib/sku/load";
import { pilotListings, toWrite } from "@/lib/sku/pilot-listings";
import { writePilotListings } from "./actions";
import { AutoRefresh } from "../../products/import/[importId]/auto-refresh";
import { DataLink } from "@/components/data-link";
import { Status } from "@/components/status";

export const metadata = { title: "SKU priority · Meravo" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const CH = { amazon: "Amazon", dtc: "Website" } as const;

async function Priority({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<{ writing?: string }> }) {
  const [{ orgId }, sp] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const { ranked, top, rows, uploads: ups, rankOf, feePct } = await loadRanking(supabase, orgId);
  const listings = pilotListings(top.map((t) => t.product_id), await loadListingState(supabase, orgId, top.map((t) => t.product_id)));
  const listingOf = new Map(listings.map((l) => [l.product_id, l]));
  const writeCount = toWrite(listings).length;
  const working = ups.some((u) => u.status === "pending" || u.status === "running") || listings.some((l) => l.state === "writing");
  const unmatched = new Map<string, { units: number; sales: number }>();
  for (const r of rows.filter((x) => x.upload_rank === 0 && !x.product_id)) {
    const u = unmatched.get(r.product_name) ?? { units: 0, sales: 0 };
    u.units += r.units; u.sales += r.sales;
    unmatched.set(r.product_name, u);
  }
  const unmatchedList = [...unmatched.entries()].sort((a, b) => b[1].sales - a[1].sales).slice(0, 15);
  const hasSales = rows.some((r) => r.upload_rank === 0);
  const feeNote = feePct === null ? `an assumed ${DEFAULT_FEE_PCT}% TikTok Shop fee (set yours on Economics)` : `your ${feePct}% TikTok Shop fee`;

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="launch" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Which products to bring to TikTok Shop first</h1>
      <p className="page-summary">
        {ranked.length === 0 ? (
          "Ranks your products by sales, margin, growth and ready claims, so you know what to list first"
        ) : (
          <>
            <strong>{top[0]?.name ?? ranked[0].name}</strong> comes first of {ranked.length} products
            {hasSales ? ` · score ${(top[0] ?? ranked[0]).score}/100` : " · upload sales to rank by what already sells"}
          </>
        )}
      </p>

      {top.length > 0 && (
        <section id="pilot" className="mt-6 rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Your first launch: port these {top.length} first</h2>
          <ol className="mt-3 grid gap-3 md:grid-cols-3">
            {top.map((r, i) => {
              const l = listingOf.get(r.product_id);
              const tone = l?.state === "approved" ? "good" : l?.state === "ready" ? "info" : l?.state === "blocked_by_check" || l?.state === "failed" ? "urgent" : "neutral";
              return (
                <li key={r.product_id} className="flex flex-col rounded-lg border border-current/15 p-4 text-sm">
                  <p className="text-xs opacity-60">#{i + 1} · score {r.score}/100</p>
                  <p className="mt-1 font-semibold"><Link href={`/app/${orgId}/products/${r.product_id}`} className="underline">{r.name}</Link></p>
                  <ul className="mt-2 space-y-1">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                  {r.blockers.length > 0 && <ul className="mt-2 space-y-1 text-amber-800">{r.blockers.map((x) => <li key={x}>! {x}</li>)}</ul>}
                  {l && (
                    <p className="mt-auto border-t border-current/10 pt-3">
                      <span className="text-xs opacity-60">TikTok Shop listing</span>
                      <span className="block"><Status tone={tone}>{l.label}</Status></span>
                      {l.draft_id && <Link href={`/app/${orgId}/launch/${r.product_id}`} className="text-xs underline">{l.state === "ready" ? "Review and approve" : "Open"}</Link>}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          {sp.writing && <p role="status" className="mt-3 text-sm font-medium text-emerald-700">Writing {sp.writing} listing{sp.writing === "1" ? "" : "s"}. This page updates by itself; each takes about a minute.</p>}
          {org.is_demo ? (
            <p className="mt-3 text-sm opacity-70">The demo brand can&apos;t use AI. Create your own brand to write listings for your top 3.</p>
          ) : writeCount > 0 ? (
            <ActionForm action={writePilotListings.bind(null, orgId)} className="mt-4 flex flex-wrap items-center gap-3">
              <button className={buttonClass}>
                Write TikTok Shop listings for {writeCount === top.length ? `all ${top.length}` : `the ${writeCount} without one`}
              </button>
              <span className="text-xs opacity-70">
                Uses only verified claims and the safety check. About $0.03 each. You approve every listing, then copy it into Seller Center; Meravo never publishes.
              </span>
            </ActionForm>
          ) : (
            <p className="mt-3 text-sm">Every pilot product has a listing. Approve the ready ones, then copy them into Seller Center from the <Link href={`/app/${orgId}/launch`} className="font-medium underline">Launch kit</Link>.</p>
          )}
          {!hasSales && <p className="mt-2 text-xs opacity-70">Tip: upload sales first so the top 3 reflect what already sells.</p>}
        </section>
      )}

      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <h2 className="text-lg font-semibold">Upload your sales</h2>
        <p className="mt-1 text-sm opacity-70">Amazon, your own website, or both. Your newest upload for each channel is used; the one before it shows the trend.</p>
        <DataLink orgId={orgId} what="Drop the Amazon Business Report and your Shopify orders export there;" hint="Amazon's dates are read from the file name." />
        {ups.length > 0 && (
          <ul className="mt-4 space-y-1 text-xs opacity-75">
            {ups.slice(0, 6).map((u) => (
              <li key={u.id}>
                {u.kind === "amazon_sales" ? "Amazon" : "Website"} · {u.file_name} · {u.status}
                {u.status === "completed" ? ` · ${u.saved_rows} rows · ${u.period_start} to ${u.period_end}${rankOf.get(u.id) === 0 ? " · in use" : ""}` : ""}
                {u.error ? ` · ${u.error}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">All products, ranked</h2>
        {ranked.length === 0 ? (
          <p className="mt-2 text-sm opacity-70">Add your products first (<Link href={`/app/${orgId}/products`} className="underline">Products</Link>), then upload sales.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-xs opacity-60">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Product</th><th className="px-3 py-2 text-right">Score</th><th className="px-3 py-2 text-right">Units / month</th><th className="px-3 py-2 text-right">Sales / month</th><th className="px-3 py-2 text-right">Margin</th><th className="px-3 py-2 text-right">Trend</th><th className="px-3 py-2 text-right">Verified claims</th><th className="px-3 py-2">To fix</th></tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {ranked.map((r, i) => (
                  <tr key={r.product_id} className="align-top">
                    <td className="px-3 py-2 tabular-nums">{i + 1}</td>
                    <td className="px-3 py-2"><Link href={`/app/${orgId}/products/${r.product_id}`} className="font-medium underline">{r.name}</Link><span className="block text-xs opacity-60">{r.channels.map((c) => CH[c]).join(" + ") || "No sales uploaded"}</span></td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.score}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.monthly_units ? r.monthly_units.toLocaleString("en-US") : "–"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.monthly_sales ? usd(r.monthly_sales) : "–"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(r.margin)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.trend === null ? "–" : `${r.trend >= 0 ? "+" : ""}${Math.round(r.trend * 100)}%`}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.verified_claims}</td>
                    <td className="px-3 py-2 text-xs text-amber-800">{r.blockers.join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs opacity-60">
          Score out of 100: sales {WEIGHTS.sales}, margin {WEIGHTS.margin}, verified claims {WEIGHTS.claims}, trend {WEIGHTS.trend}, product facts {WEIGHTS.facts}.
          Products that already sell on Amazon or your website rank first. Margin uses each product&apos;s unit cost and {feeNote}; creator commissions and samples come on top.
        </p>
      </section>

      {unmatchedList.length > 0 && (
        <section className="mt-8 rounded-xl border border-amber-500/40 p-5">
          <h2 className="text-lg font-semibold">Selling, but not in your Meravo catalog</h2>
          <p className="mt-1 text-sm opacity-70">These sold in your newest upload but don&apos;t match a product by name. Add them on <Link href={`/app/${orgId}/products`} className="underline">Products</Link> (same name) and upload again to rank them.</p>
          <ul className="mt-3 space-y-1 text-sm">
            {unmatchedList.map(([name, v]) => <li key={name}>{name} <span className="opacity-60">· {v.units.toLocaleString("en-US")} units · {usd(v.sales)}</span></li>)}
          </ul>
        </section>
      )}
    </>
  );
}

export default function PriorityPage(props: PageProps<"/app/[orgId]/launch/priority">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Ranking your products…</p>}>
        <Priority params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
