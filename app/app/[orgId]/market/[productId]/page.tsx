import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { summarise } from "@/lib/market/sales";
import { MarketVideoLink, type MarketVideo } from "../video-link";
import { snapshotsFor, videosFor } from "../data";

export const metadata = { title: "Product sales · Meravo" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-US").format(Math.round(n)));
const day = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const CONF: Record<string, string> = { high: "strong match", medium: "likely", low: "possible" };

function JumpVideos({ credits, videos, searched }: { credits: { video_id: string; est_units: number; share: number; confidence: string }[]; videos: Map<string, MarketVideo>; searched: boolean }) {
  if (!credits.length) {
    return <span className="block text-xs opacity-70">{searched ? "No linked video was posted in the 3 days before. The jump may come from ads, a LIVE or a video we couldn't find." : "Looking for the videos behind this jump: checked once a day after the snapshot."}</span>;
  }
  return (
    <ul className="mt-2 space-y-1">
      {credits.map((c) => {
        const v = videos.get(c.video_id);
        return (
          <li key={c.video_id} className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="font-semibold tabular-nums">~{n0(Number(c.est_units))} units</span>
            <span className="opacity-70">({Math.round(Number(c.share) * 100)}%, {CONF[c.confidence] ?? c.confidence})</span>
            {v ? <MarketVideoLink v={v} /> : <span className="opacity-60">video</span>}
          </li>
        );
      })}
    </ul>
  );
}

async function Product({ params }: { params: Promise<{ orgId: string; productId: string }> }) {
  const { orgId, productId } = await params;
  if (!UUID.test(productId)) notFound();
  const supabase = await createClient();
  const [{ data: org }, { data: p }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    supabase.from("market_products").select("id, title, brand, shop_name, url, latest_sold_count, latest_price, rating, review_count, first_seen_at").eq("id", productId).maybeSingle(),
  ]);
  if (!org || !p) notFound();
  const snaps = (await snapshotsFor(supabase, [productId], "2026-01-01")).get(productId) ?? [];
  const s = summarise(snaps);
  const [{ data: creditRows }, { data: searchRows }] = await Promise.all([
    supabase.from("market_video_credits").select("video_id, jump_date, est_units, share, confidence, candidates").eq("product_id", productId).order("est_units", { ascending: false }),
    supabase.from("market_jump_searches").select("jump_date, videos_found").eq("product_id", productId),
  ]);
  const credits = (creditRows ?? []) as { video_id: string; jump_date: string; est_units: number; share: number; confidence: string; candidates: number }[];
  const videos = await videosFor(supabase, credits.map((c) => c.video_id));
  const searched = new Set((searchRows ?? []).map((r) => r.jump_date as string));
  const days = s.days.slice(-60);
  const max = Math.max(1, ...days.map((d) => d.units));
  const jumpDates = new Set(s.jumps.map((j) => j.date));

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="market" />
      <p className="mt-4 text-sm"><Link href={`/app/${orgId}/market`} className="underline">Skincare sales</Link></p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{p.title}</h1>
      <p className="mt-1 text-sm opacity-80">
        {p.brand ?? p.shop_name ?? "Unknown brand"} · {n0(p.latest_sold_count)} sold all-time · {p.latest_price !== null ? `$${Number(p.latest_price).toFixed(2)}` : "–"}
        {p.rating ? ` · ${Number(p.rating).toFixed(1)} rating (${n0(p.review_count)} reviews)` : ""}
        {p.url && <> · <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline">TikTok Shop page ↗</a></>}
      </p>

      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-current/15 p-4"><p className="text-xs opacity-70">Units, last 7 days</p><p className="mt-1 text-2xl font-semibold">{n0(s.units7d)}</p></div>
        <div className="rounded-xl border border-current/15 p-4"><p className="text-xs opacity-70">Units, last 28 days</p><p className="mt-1 text-2xl font-semibold">{n0(s.units28d)}</p></div>
        <div className="rounded-xl border border-current/15 p-4"><p className="text-xs opacity-70">Sales jumps</p><p className="mt-1 text-2xl font-semibold">{s.jumps.length}</p></div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Units sold per day</h2>
        {days.length < 2 ? <p className="mt-2 text-sm opacity-70">Building history: this needs at least two daily snapshots.</p> : (
          <figure className="mt-3 overflow-x-auto">
            <svg width={days.length * 14} height={140} role="img" aria-label="Units sold per day" className="text-[var(--accent)]">
              {days.map((d, i) => {
                const h = Math.max(1, (d.units / max) * 110);
                return (
                  <g key={d.date}>
                    <rect x={i * 14} y={120 - h} width={10} height={h} fill="currentColor" opacity={jumpDates.has(d.date) ? 1 : 0.45}><title>{`${day(d.date)}: ${n0(d.units)} units`}</title></rect>
                    {i % 7 === 0 && <text x={i * 14} y={136} fontSize={9} fill="currentColor" opacity={0.6}>{day(d.date)}</text>}
                  </g>
                );
              })}
            </svg>
            <figcaption className="mt-1 text-xs opacity-60">Darker bars are sales jumps.</figcaption>
          </figure>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Sales jumps</h2>
        {s.jumps.length === 0 ? <p className="mt-2 text-sm opacity-70">None yet.</p> : (
          <ul className="mt-2 space-y-2 text-sm">
            {[...s.jumps].reverse().map((j) => (
              <li key={j.date} className="rounded-xl border border-current/15 p-3">
                <span className="font-medium">{day(j.date)}</span>: {n0(j.units)} units, {j.ratio}× the usual {n0(j.baseline)} a day
                {" "}({n0(j.units - j.baseline)} extra).
                <JumpVideos credits={credits.filter((c) => c.jump_date === j.date)} videos={videos} searched={searched.has(j.date)} />
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs opacity-60">
          How videos get credit: Meravo searches TikTok for recent videos about this product and keeps only ones that link to this exact
          product (strong match) or link to a shop product and name the brand. A jump&apos;s extra units are shared by views, favouring
          videos closer to the jump. It&apos;s an estimate from public data: ads and LIVEs aren&apos;t seen.
        </p>
      </section>
    </>
  );
}

export default function MarketProductPage(props: PageProps<"/app/[orgId]/market/[productId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <Product params={props.params} />
      </Suspense>
    </main>
  );
}
