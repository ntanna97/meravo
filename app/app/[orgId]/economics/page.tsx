import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { buttonClass, inputClass } from "@/lib/ui";
import { economics, type DayTotals } from "@/lib/commerce/imports";
import { AutoRefresh } from "../products/import/[importId]/auto-refresh";
import { DataLink } from "@/components/data-link";
import { saveCostSettings } from "./actions";

export const metadata = { title: "Economics · Meravo" };

const RANGES = {
  "30": "Last 30 days",
  "90": "Last 90 days",
  all: "All time",
} as const;
const usd = (n: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
const usd2 = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n,
  );
const iso = (d: Date) => d.toISOString().slice(0, 10);

function Tile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-xl border border-current/15 p-4">
      <p className="text-xs opacity-60">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-red-700" : ""}`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs opacity-60">{hint}</p>}
    </div>
  );
}

async function Economics({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId } = await params;
  const sp = await searchParams;
  const range = (
    typeof sp.range === "string" && sp.range in RANGES ? sp.range : "30"
  ) as keyof typeof RANGES;
  const supabase = await createClient();
  const today = new Date();
  const to = iso(today);
  const from =
    range === "all"
      ? "2000-01-01"
      : iso(new Date(today.getTime() - (Number(range) - 1) * 86_400_000));
  const [
    { data: org, error: orgError },
    { data: daily, error: dailyError },
    { data: byProduct, error: byProductError },
    { data: brand, error: brandError },
    { data: products, error: productsError },
    { data: uploads, error: uploadsError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle(),
    supabase.rpc("economics_daily", { p_org: orgId, p_from: from, p_to: to }),
    supabase.rpc("economics_by_product", {
      p_org: orgId,
      p_from: from,
      p_to: to,
    }),
    supabase
      .from("brand_profiles")
      .select("shop_fee_pct")
      .eq("org_id", orgId)
      .maybeSingle(),
    supabase
      .from("products")
      .select("id, name, unit_cost_cents")
      .eq("org_id", orgId)
      .order("name"),
    supabase
      .from("commerce_uploads")
      .select(
        "id, kind, file_name, status, saved_rows, period_start, period_end, error, created_at",
      )
      .eq("org_id", orgId)
      .in("kind", ["shop_orders", "ad_spend"])
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  if (
    [
      orgError,
      dailyError,
      byProductError,
      brandError,
      productsError,
      uploadsError,
    ].some(Boolean)
  )
    throw new Error("Could not load this workspace view");
  if (!org) notFound();
  const days = ((daily ?? []) as DayTotals[]).map((d) => ({
    ...d,
    net_sales: Number(d.net_sales),
    refunds: Number(d.refunds),
    cogs: Number(d.cogs),
    ad_spend: Number(d.ad_spend),
    ad_gmv: Number(d.ad_gmv),
  }));
  const fee =
    brand?.shop_fee_pct === null || brand?.shop_fee_pct === undefined
      ? null
      : Number(brand.shop_fee_pct);
  const e = economics(days, fee);
  const working = (uploads ?? []).some(
    (u) => u.status === "pending" || u.status === "running",
  );
  const hasOrders = e.orders > 0;
  const maxSales = Math.max(1, ...days.map((d) => d.net_sales - d.refunds));
  type P = {
    product_id: string | null;
    product_name: string;
    orders: number;
    units: number;
    net_sales: number;
    refunds: number;
    unit_cost_cents: number | null;
    cogs: number | null;
  };
  const rows = (byProduct ?? []) as P[];
  const dayProfit = (d: (typeof days)[number]) =>
    d.net_sales -
    d.refunds -
    (d.net_sales - d.refunds) * ((fee ?? 0) / 100) -
    d.cogs -
    d.ad_spend;

  const warnings: string[] = [];
  if (fee === null)
    warnings.push(
      "Set your TikTok Shop fee % below. Fees are counted as $0 until you do.",
    );
  if (e.cogs_missing_units > 0)
    warnings.push(
      `${e.cogs_missing_units} units sold have no product cost, so profit is overstated. Add costs below (unmatched product names can't be costed yet).`,
    );
  if (hasOrders && e.ad_spend === 0)
    warnings.push(
      "No ad spend uploaded for these dates. Profit ignores ads until you upload the Ads report.",
    );

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="economics" />
      <div className="mt-6 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Economics</h1>
        <div className="flex gap-3 text-sm">
          {Object.entries(RANGES).map(([k, v]) => (
            <Link
              key={k}
              href={`?range=${k}`}
              className={
                k === range
                  ? "font-semibold underline"
                  : "opacity-70 hover:opacity-100"
              }
            >
              {v}
            </Link>
          ))}
        </div>
      </div>
      <p className="mt-2 max-w-2xl text-sm opacity-70">
        Direct money from your TikTok Shop orders and TikTok Ads spend: what
        came in, what it cost, and what&apos;s left. These are direct results,
        not proof of what caused them. That&apos;s what Tests are for.
      </p>
      {sp.saved === "1" && (
        <p className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm">
          Saved.
        </p>
      )}

      {!hasOrders && e.ad_spend === 0 ? (
        <p className="mt-8 rounded-xl border border-current/15 p-5 text-sm opacity-70">
          No orders or ad spend for these dates yet. Upload your exports below.
        </p>
      ) : (
        <>
          <section className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tile
              label="Sales after refunds"
              value={usd(e.net_sales - e.refunds)}
              hint={`${e.orders} orders · ${e.units} units · ${usd(e.refunds)} refunded`}
            />
            <Tile
              label="Ad spend"
              value={usd(e.ad_spend)}
              hint={
                e.roas === null
                  ? "No ad spend"
                  : `Return on ad spend ${e.roas.toFixed(2)}× (all sales)`
              }
            />
            <Tile
              label="Fees + product costs"
              value={usd(e.fees + e.cogs)}
              hint={`${usd(e.fees)} fees${fee === null ? " (fee % not set)" : ` at ${fee}%`} · ${usd(e.cogs)} product costs`}
            />
            <Tile
              label="Profit after all costs"
              value={usd(e.contribution)}
              hint={
                e.margin === null
                  ? undefined
                  : `${Math.round(e.margin * 100)}% of sales`
              }
              tone={e.contribution >= 0 ? "good" : "bad"}
            />
          </section>
          {e.ad_roas !== null && (
            <p className="mt-2 text-xs opacity-60">
              TikTok Ads says its ads drove {usd(e.ad_spend * e.ad_roas)} in
              sales ({e.ad_roas.toFixed(2)}× spend). That&apos;s TikTok&apos;s
              own attribution, which usually over-credits ads.
            </p>
          )}
          {warnings.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}

          {days.length > 0 && (
            <section className="mt-8">
              <h2 className="text-lg font-semibold">
                Sales after refunds, by day
              </h2>
              <div
                className="sales-chart mt-3 flex h-40 items-end gap-[2px] border-b border-current/20"
                role="img"
                aria-label="Daily sales after refunds. Exact numbers are in the table below."
              >
                {days.map((d) => {
                  const v = Math.max(0, d.net_sales - d.refunds);
                  return (
                    <div
                      key={d.day}
                      className="group relative flex h-full max-w-12 flex-1 items-end"
                      title={`${d.day}: ${usd2(v)} sales · ${usd2(d.ad_spend)} ad spend · ${usd2(dayProfit(d))} profit`}
                    >
                      <div
                        className="w-full rounded-t"
                        style={{
                          height: `${Math.max(v > 0 ? 2 : 0, (v / maxSales) * 100)}%`,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="mt-1 flex justify-between text-xs opacity-60">
                <span>{days[0].day}</span>
                <span>{days[days.length - 1].day}</span>
              </div>
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  Show the numbers by day
                </summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[600px] text-right tabular-nums">
                    <thead className="opacity-60">
                      <tr>
                        <th className="py-1 text-left font-medium">Day</th>
                        <th className="font-medium">Orders</th>
                        <th className="font-medium">Sales</th>
                        <th className="font-medium">Refunds</th>
                        <th className="font-medium">Ad spend</th>
                        <th className="font-medium">Product costs</th>
                        <th className="font-medium">Profit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...days].reverse().map((d) => (
                        <tr key={d.day} className="border-t border-current/10">
                          <td className="py-1 text-left">{d.day}</td>
                          <td>{d.orders}</td>
                          <td>{usd2(d.net_sales)}</td>
                          <td>{usd2(d.refunds)}</td>
                          <td>{usd2(d.ad_spend)}</td>
                          <td>
                            {usd2(d.cogs)}
                            {d.cogs_missing_units ? "*" : ""}
                          </td>
                          <td
                            className={dayProfit(d) >= 0 ? "" : "text-red-700"}
                          >
                            {usd2(dayProfit(d))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-1 text-xs opacity-60">
                    * some units have no product cost yet.
                  </p>
                </div>
              </details>
            </section>
          )}

          {rows.length > 0 && (
            <section className="mt-8">
              <h2 className="text-lg font-semibold">By product</h2>
              <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
                <table className="w-full min-w-[640px] text-sm tabular-nums">
                  <thead className="text-left opacity-60">
                    <tr>
                      <th className="px-3 py-2 font-medium">Product</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Orders
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Units
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Sales after refunds
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Product costs
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Gross profit
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-current/10">
                    {rows.map((r, i) => {
                      const sales = Number(r.net_sales) - Number(r.refunds);
                      return (
                        <tr key={i}>
                          <td className="px-3 py-2">
                            {r.product_id ? (
                              <Link
                                href={`/app/${orgId}/products/${r.product_id}`}
                                className="underline"
                              >
                                {r.product_name}
                              </Link>
                            ) : (
                              <span>
                                {r.product_name}{" "}
                                <span className="text-xs opacity-60">
                                  (not matched to a Meravo product)
                                </span>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">{r.orders}</td>
                          <td className="px-3 py-2 text-right">{r.units}</td>
                          <td className="px-3 py-2 text-right">
                            {usd2(sales)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {r.cogs === null ? "–" : usd2(Number(r.cogs))}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {r.cogs === null
                              ? "–"
                              : usd2(
                                  sales -
                                    Number(r.cogs) -
                                    sales * ((fee ?? 0) / 100),
                                )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-1 text-xs opacity-60">
                Gross profit = sales after refunds − product costs − TikTok Shop
                fees (ad spend isn&apos;t split by product).
              </p>
            </section>
          )}
        </>
      )}

      <section className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Your uploads</h2>
          <DataLink orgId={orgId} what="Drop your TikTok Shop orders and TikTok Ads spend exports there." hint="Shoppers' details never leave your browser." />
          {(uploads ?? []).length > 0 && (
            <ul className="mt-4 space-y-1 text-xs opacity-70">
              {(uploads ?? []).map((u) => (
                <li key={u.id}>
                  {u.kind === "shop_orders" ? "TikTok Shop orders" : "TikTok Ads spend"} · {u.file_name}{" "}
                  · {u.status}
                  {u.status === "completed"
                    ? ` · ${u.saved_rows} rows · ${u.period_start} to ${u.period_end}`
                    : ""}
                  {u.error ? ` · ${u.error}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Your costs</h2>
          <ActionForm
            action={saveCostSettings.bind(null, orgId)}
            className="mt-3 space-y-3 text-sm"
          >
            <label className="flex flex-col gap-1">
              <span className="font-medium">TikTok Shop fee (%)</span>
              <input
                name="shop_fee_pct"
                inputMode="decimal"
                defaultValue={fee ?? ""}

                placeholder="e.g. 8"
                className={inputClass}
              />
              <span className="text-xs opacity-60">
                The referral fee from your Seller Center fee schedule. It varies
                by category and changes over time, so check yours.
              </span>
            </label>
            <p className="font-medium">
              What each unit costs you (product + packaging)
            </p>
            {(products ?? []).length === 0 ? (
              <p className="opacity-60">No products yet.</p>
            ) : (
              <div className="space-y-2">
                {(products ?? []).map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="truncate">{p.name}</span>
                    <input
                      name={`cost_${p.id}`}
                      inputMode="decimal"
                      defaultValue={
                        p.unit_cost_cents === null
                          ? ""
                          : (p.unit_cost_cents / 100).toFixed(2)
                      }

                      placeholder="$"
                      className={`${inputClass} max-w-[7rem]`}
                    />
                  </label>
                ))}
              </div>
            )}
            <button className={buttonClass}>Save costs</button>
          </ActionForm>
        </div>
      </section>
    </>
  );
}

export default function EconomicsPage(
  props: PageProps<"/app/[orgId]/economics">,
) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading economics…</p>}>
        <Economics params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
