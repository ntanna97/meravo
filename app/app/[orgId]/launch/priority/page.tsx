import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { productScore } from "@/lib/completeness";
import { DEFAULT_FEE_PCT, pilot, rankSkus, WEIGHTS, type RankSales } from "@/lib/sku/rank";
import { AutoRefresh } from "../../products/import/[importId]/auto-refresh";
import { CommerceUpload } from "../../economics/commerce-upload";

export const metadata = { title: "SKU priority · Meravo" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const pct = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const CH = { amazon: "Amazon", dtc: "Website" } as const;

async function Priority({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: products }, { data: brand }, { data: uploads }] = await Promise.all([
    supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("products").select("id, name, category, price_cents, unit_cost_cents, size, ingredients, description, product_claims(status)").eq("org_id", orgId).order("created_at").limit(500),
    supabase.from("brand_profiles").select("shop_fee_pct").eq("org_id", orgId).maybeSingle(),
    supabase.from("commerce_uploads").select("id, kind, status, file_name, saved_rows, period_start, period_end, error, created_at")
      .eq("org_id", orgId).in("kind", ["amazon_sales", "dtc_sales"]).order("created_at", { ascending: false }).limit(20),
  ]);
  if (!org) notFound();
  const ups = (uploads ?? []) as { id: string; kind: string; status: string; file_name: string; saved_rows: number; period_start: string | null; period_end: string | null; error: string | null; created_at: string }[];
  const working = ups.some((u) => u.status === "pending" || u.status === "running");
  // Newest completed upload per channel = rank 0 (what the ranking uses); the one before = rank 1 (for the trend only).
  const rankOf = new Map<string, number>();
  for (const kind of ["amazon_sales", "dtc_sales"]) ups.filter((u) => u.kind === kind && u.status === "completed").slice(0, 2).forEach((u, i) => rankOf.set(u.id, i));
  const ids = [...rankOf.keys()];
  const rows: (RankSales & { product_name: string })[] = [];
  for (let from = 0; ids.length; from += 1000) {
    const { data } = await supabase.from("channel_sku_sales").select("upload_id, product_id, product_name, channel, period_start, period_end, units, sales_usd, returns_units")
      .in("upload_id", ids).range(from, from + 999);
    for (const r of data ?? []) rows.push({
      product_id: r.product_id as string | null, product_name: r.product_name as string, channel: r.channel as "amazon" | "dtc",
      period_start: r.period_start as string, period_end: r.period_end as string, units: Number(r.units), sales: Number(r.sales_usd),
      returns: r.returns_units === null ? null : Number(r.returns_units), upload_rank: rankOf.get(r.upload_id as string) ?? 9,
    });
    if (!data || data.length < 1000) break;
  }

  type P = { id: string; name: string; category: string | null; price_cents: number | null; unit_cost_cents: number | null; size: string | null; ingredients: string | null; description: string | null; product_claims: { status: string }[] | null };
  const list = (products ?? []) as P[];
  const ranked = rankSkus(list.map((p) => {
    const verified = (p.product_claims ?? []).filter((c) => c.status === "verified").length;
    return { id: p.id, name: p.name, price_cents: p.price_cents, unit_cost_cents: p.unit_cost_cents, verified_claims: verified, facts_percent: productScore({ ...p, verified_claims: verified }).percent };
  }), rows, brand?.shop_fee_pct === null || brand?.shop_fee_pct === undefined ? null : Number(brand.shop_fee_pct));
  const top = pilot(ranked);
  const unmatched = new Map<string, { units: number; sales: number }>();
  for (const r of rows.filter((x) => x.upload_rank === 0 && !x.product_id)) {
    const u = unmatched.get(r.product_name) ?? { units: 0, sales: 0 };
    u.units += r.units; u.sales += r.sales;
    unmatched.set(r.product_name, u);
  }
  const unmatchedList = [...unmatched.entries()].sort((a, b) => b[1].sales - a[1].sales).slice(0, 15);
  const hasSales = rows.some((r) => r.upload_rank === 0);
  const feeNote = brand?.shop_fee_pct === null || brand?.shop_fee_pct === undefined ? `an assumed ${DEFAULT_FEE_PCT}% TikTok Shop fee (set yours on Economics)` : `your ${Number(brand.shop_fee_pct)}% TikTok Shop fee`;

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="launch" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Which products to bring to TikTok Shop first</h1>
      <p className="mt-2 max-w-3xl text-sm opacity-80">
        Upload your Amazon and website sales. Meravo ranks every product by how well it already sells, its margin after TikTok Shop fees,
        whether it&apos;s growing, and whether its claims and facts are ready for listings and creator briefs. Plain maths, no AI: every reason is shown.
      </p>

      {top.length > 0 && (
        <section className="mt-6 rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Your first launch: port these {top.length} first</h2>
          <ol className="mt-3 grid gap-3 md:grid-cols-3">
            {top.map((r, i) => (
              <li key={r.product_id} className="rounded-lg border border-current/15 p-4 text-sm">
                <p className="text-xs opacity-60">#{i + 1} · score {r.score}/100</p>
                <p className="mt-1 font-semibold"><Link href={`/app/${orgId}/products/${r.product_id}`} className="underline">{r.name}</Link></p>
                <ul className="mt-2 space-y-1">{r.reasons.map((x) => <li key={x}>✓ {x}</li>)}</ul>
                {r.blockers.length > 0 && <ul className="mt-2 space-y-1 text-amber-800">{r.blockers.map((x) => <li key={x}>! {x}</li>)}</ul>}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm">
            Next: <Link href={`/app/${orgId}/launch`} className="font-medium underline">draft TikTok Shop listings for these in the Launch kit</Link>
            {!hasSales && " (or upload sales first so the ranking reflects what already sells)"}.
          </p>
        </section>
      )}

      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <h2 className="text-lg font-semibold">Upload your sales</h2>
        <p className="mt-1 text-sm opacity-70">Amazon, your own website, or both. Your newest upload for each channel is used; the one before it shows the trend.</p>
        <div className="mt-4"><CommerceUpload orgId={orgId} kinds={["amazon_sales", "dtc_sales"]} /></div>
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
              <thead className="text-xs uppercase tracking-[0.08em] opacity-60">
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
        <Priority params={props.params} />
      </Suspense>
    </main>
  );
}
