import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { summarise, todayNY } from "@/lib/market/sales";
import { labelledVideosSince, snapshotsFor, videosFor } from "./data";
import { backtest } from "@/lib/market/score";
import { MARKET_DIMENSIONS, SOLID, marketLabel, marketPatterns, type MarketDim } from "@/lib/market/patterns";
import { MarketVideoLink } from "./video-link";
import { topMovers, unitsPer1k } from "@/lib/market/attribution";
import { snapshotNow } from "./actions";

export const metadata = { title: "Skincare sales · Meravo" };

const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-US").format(Math.round(n)));
const usd = (n: number | null) => (n === null ? "–" : `$${Number(n).toFixed(2)}`);
const day = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** Tiny bar chart of units per day (last 28 days). */
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="text-xs opacity-60">building history…</span>;
  const max = Math.max(...values, 1);
  const w = 3, gap = 1;
  return (
    <svg width={values.length * (w + gap)} height={24} aria-hidden="true" className="text-[var(--accent)]">
      {values.map((v, i) => <rect key={i} x={i * (w + gap)} y={24 - Math.max(1, (v / max) * 24)} width={w} height={Math.max(1, (v / max) * 24)} fill="currentColor" />)}
    </svg>
  );
}

async function Market({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: org }, { data: runs }, { data: products }, { data: admin }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    supabase.from("market_runs").select("snapshot_date, status, products_found, new_products, error, created_at").order("created_at", { ascending: false }).limit(10),
    supabase.from("market_products").select("id, title, brand, shop_name, url, latest_sold_count, latest_price, rating").eq("segment", "skincare")
      .order("latest_sold_count", { ascending: false, nullsFirst: false }).limit(300),
    supabase.rpc("is_platform_admin"),
  ]);
  if (!org) notFound();
  const since = new Date(Date.parse(`${todayNY()}T00:00:00Z`) - 35 * 86_400_000).toISOString().slice(0, 10);
  const list = (products ?? []) as { id: string; title: string; brand: string | null; shop_name: string | null; url: string | null; latest_sold_count: number | null; latest_price: number | null; rating: number | null }[];
  const snaps = list.length ? await snapshotsFor(supabase, list.map((p) => p.id), since) : new Map();
  const rows = list.map((p) => ({ p, s: summarise(snaps.get(p.id) ?? []) }))
    .sort((a, b) => (b.s.units7d ?? -1) - (a.s.units7d ?? -1) || Number(b.p.latest_sold_count ?? 0) - Number(a.p.latest_sold_count ?? 0));
  const { data: creditRows } = await supabase.from("market_video_credits").select("product_id, video_id, est_units, confidence")
    .gte("jump_date", new Date(Date.parse(`${todayNY()}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10)).limit(2000);
  const credits = (creditRows ?? []) as { product_id: string; video_id: string; est_units: number; confidence: string }[];
  const movers = topMovers(credits).slice(0, 12);
  const moverVideos = await videosFor(supabase, movers.map((m) => m.video_id));
  const productOf = new Map(credits.map((c) => [c.video_id, c.product_id]));
  const titleOf = new Map(list.map((p) => [p.id, p.title]));
  const labelledVideos = await labelledVideosSince(supabase, new Date(Date.parse(`${todayNY()}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10));
  const sells = marketPatterns(labelledVideos);
  const record = backtest(labelledVideos);
  const SHOW: MarketDim[] = ["hook_type", "format", "creator_type", "creator_size", "length", "demo_style"];
  const lastRun = (runs ?? []).find((r) => r.status === "completed") ?? null;
  const historyDays = Math.max(0, ...rows.map((r) => r.s.historyDays));
  const jumpsThisWeek = rows.flatMap((r) => r.s.jumps.filter((j) => Date.parse(j.date) >= Date.parse(todayNY()) - 7 * 86_400_000).map((j) => ({ ...j, r })))
    .sort((a, b) => b.ratio - a.ratio).slice(0, 8);

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="market" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Skincare sales on TikTok Shop</h1>
      <p className="mt-2 max-w-3xl text-sm opacity-80">
        Every day Meravo reads the public &ldquo;sold&rdquo; count on the top skincare products and works out how many units each sold, and
        when sales suddenly jumped. Each jump is then matched to the videos posted just before it, so you can see which videos
        actually moved units. Estimates from public data, not shop reports.
      </p>
      {sp.started && <p className="mt-4 rounded-lg border border-current/20 bg-current/5 px-4 py-2 text-sm">Today&apos;s snapshot is on its way: about 5–10 minutes.</p>}

      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-current/15 p-4"><p className="text-xs opacity-70">Products tracked</p><p className="mt-1 text-2xl font-semibold">{n0(list.length)}</p></div>
        <div className="rounded-xl border border-current/15 p-4"><p className="text-xs opacity-70">Days of history</p><p className="mt-1 text-2xl font-semibold">{historyDays}</p>
          <p className="text-xs opacity-60">{historyDays < 14 ? "Patterns get useful after about 2–4 weeks." : "Enough to spot jumps."}</p></div>
        <div className="rounded-xl border border-current/15 p-4"><p className="text-xs opacity-70">Last snapshot</p>
          <p className="mt-1 text-2xl font-semibold">{lastRun ? day(lastRun.snapshot_date as string) : "Not yet"}</p>
          <p className="text-xs opacity-60">{lastRun ? `${n0(lastRun.products_found as number)} products` : "Waiting for the tracker to be switched on."}</p></div>
      </section>
      {(runs ?? [])[0]?.status === "failed" && <p className="mt-3 text-sm text-amber-800">The last snapshot didn&apos;t finish: {(runs ?? [])[0].error}</p>}
      {admin && (
        <ActionForm action={snapshotNow.bind(null, orgId)} className="mt-3">
          <button className="secondary-button">Take today&apos;s snapshot now (admin)</button>
        </ActionForm>
      )}

      {jumpsThisWeek.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Biggest sales jumps this week</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {jumpsThisWeek.map((j) => (
              <li key={`${j.r.p.id}-${j.date}`} className="rounded-xl border border-current/15 p-3 text-sm">
                <Link href={`/app/${orgId}/market/${j.r.p.id}`} className="font-medium underline">{j.r.p.title.slice(0, 80)}</Link>
                <p className="opacity-80">{day(j.date)}: {n0(j.units)} units, {j.ratio}× its usual {n0(j.baseline)}/day</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold">What sells in skincare</h2>
        <p className="mt-1 max-w-3xl text-sm opacity-80">
          Units sold per 1,000 views for the videos linked to sales jumps (last 90 days), by style.
          {sells.overallPer1k !== null && <> Average: <strong>{sells.overallPer1k}</strong> units per 1,000 views across {sells.videos} videos ({sells.labelled} labelled).</>}
        </p>
        {sells.overallPer1k === null ? (
          <p className="mt-2 text-sm opacity-70">Not enough yet. This fills in as sales jumps get matched to videos, usually after 2–4 weeks of tracking.</p>
        ) : (
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {SHOW.map((dim) => {
              const rows = sells.patterns.filter((p) => p.dimension === dim).slice(0, 5);
              if (!rows.length) return null;
              const max = Math.max(...rows.map((r) => r.per1k), sells.overallPer1k ?? 0, 0.01);
              return (
                <div key={dim} className="rounded-xl border border-current/15 p-4">
                  <h3 className="text-sm font-semibold">{MARKET_DIMENSIONS[dim]}</h3>
                  <ul className="mt-2 space-y-2">
                    {rows.map((r) => (
                      <li key={r.value} className="text-xs">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-medium">{marketLabel(dim, r.value)}{!r.solid && <span className="ml-1 rounded bg-current/10 px-1 py-0.5 text-[10px] uppercase tracking-wide opacity-70">early signal</span>}</span>
                          <span className="tabular-nums">{r.per1k} <span className="opacity-60">· {r.videos} videos</span></span>
                        </div>
                        <div className="mt-1 h-1.5 rounded bg-current/10" aria-hidden="true">
                          <div className="h-1.5 rounded bg-[var(--accent)]" style={{ width: `${Math.max(2, (r.per1k / max) * 100)}%`, opacity: r.solid ? 1 : 0.4 }} />
                        </div>
                        {r.lift !== null && r.solid && <span className="opacity-70">{r.lift >= 0 ? "+" : ""}{Math.round(r.lift * 100)}% vs average</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-4 rounded-xl border border-current/15 p-4 text-sm">
          <h3 className="font-semibold">&ldquo;Will this sell?&rdquo; score: track record</h3>
          {record ? (
            <>
              <p className="mt-1">
                Scored on {record.checked} videos it hadn&apos;t seen: it called <strong>above or below average correctly {Math.round(record.hitRate * 100)}%</strong> of
                the time (a coin flip gets 50%).{record.beatPicked > 0 && <> Of the {record.beatPicked} videos it said would beat average, <strong>{record.beatHit}</strong> did.</>}
              </p>
              <p className="mt-1 text-xs opacity-60">
                Each video is scored using only the other videos&apos; data, then compared with how it actually sold.
                {record.rankCorr !== null && ` Ranking agreement: ${record.rankCorr} (1 = perfect, 0 = none).`}
              </p>
            </>
          ) : (
            <p className="mt-1 opacity-70">Needs at least 10 labelled videos with sales before it can be checked. Ideas and briefs still show their score with its reasons.</p>
          )}
        </div>
        <p className="mt-2 text-xs opacity-60">
          Labels come from each video&apos;s caption and spoken words (AI, text only). &ldquo;Early signal&rdquo; = fewer than {SOLID.videos} videos or {new Intl.NumberFormat("en-US").format(SOLID.views)} views: interesting, not proven.
          Public estimates; skincare brands&apos; weekly briefs use the proven rows as extra evidence.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Videos that moved the most units (last 30 days)</h2>
        {movers.length === 0 ? (
          <p className="mt-2 text-sm opacity-70">None yet. After each snapshot Meravo looks for the videos posted just before any new sales jump.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-[0.08em] opacity-60">
                <tr><th className="px-3 py-2">Video</th><th className="px-3 py-2">Product</th><th className="px-3 py-2 text-right">Est. units moved</th><th className="px-3 py-2 text-right">Units per 1,000 views</th><th className="px-3 py-2">Match</th></tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {movers.map((m) => {
                  const v = moverVideos.get(m.video_id);
                  const pid = productOf.get(m.video_id);
                  return (
                    <tr key={m.video_id}>
                      <td className="max-w-[340px] px-3 py-2 text-xs">{v ? <MarketVideoLink v={v} /> : "Video"}</td>
                      <td className="max-w-[220px] px-3 py-2 text-xs">{pid ? <Link href={`/app/${orgId}/market/${pid}`} className="underline">{(titleOf.get(pid) ?? "Product").slice(0, 50)}</Link> : ""}</td>
                      <td className="px-3 py-2 text-right tabular-nums">~{n0(m.est_units)}{m.jumps > 1 ? <span className="block text-xs opacity-60">{m.jumps} jumps</span> : null}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{unitsPer1k(m.est_units, v?.views ?? null) ?? "–"}</td>
                      <td className="px-3 py-2 text-xs">{m.best === "high" ? "Strong" : m.best === "medium" ? "Likely" : "Possible"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs opacity-60">Estimates: each jump&apos;s extra units are shared between the linked videos posted in the 3 days before it, by views. Ads and LIVEs aren&apos;t seen, so some jumps stay unexplained.</p>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Top skincare products</h2>
        {list.length === 0 ? <p className="mt-2 text-sm opacity-70">Nothing yet. Products appear after the first snapshot.</p> : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-[0.08em] opacity-60">
                <tr><th className="px-3 py-2">Product</th><th className="px-3 py-2 text-right">Units, last 7 days</th><th className="px-3 py-2 text-right">Yesterday</th><th className="px-3 py-2">Last 4 weeks</th><th className="px-3 py-2 text-right">Jumps</th><th className="px-3 py-2 text-right">Sold all-time</th><th className="px-3 py-2 text-right">Price</th></tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {rows.slice(0, 150).map(({ p, s }) => (
                  <tr key={p.id}>
                    <td className="max-w-[320px] px-3 py-2"><Link href={`/app/${orgId}/market/${p.id}`} className="font-medium underline">{p.title.slice(0, 70)}</Link><span className="block text-xs opacity-70">{p.brand ?? p.shop_name ?? ""}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums">{n0(s.units7d)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{n0(s.lastDay)}</td>
                    <td className="px-3 py-2"><Spark values={s.days.slice(-28).map((d) => d.units)} /></td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.jumps.length || ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{n0(p.latest_sold_count)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{usd(p.latest_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs opacity-60">&ldquo;Sold&rdquo; is TikTok Shop&apos;s own public running total (minus returns). A jump = a day selling at least 3× the product&apos;s usual and at least 30 units.</p>
      </section>
    </>
  );
}

export default function MarketPage(props: PageProps<"/app/[orgId]/market">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading skincare sales…</p>}>
        <Market params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
