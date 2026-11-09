import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { FEED, FLAGS, raterStats, videoScores, type Flag } from "@/lib/review/ratings";
import { ReviewTabs } from "../review-tabs";
import { loadRatingData } from "../rating-data";

export const metadata = { title: "Expert scores · Meravo" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(n);
const stars = (n: number | null) => (n === null ? "–" : n.toFixed(1));

async function Scores({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const data = await loadRatingData(supabase, orgId);
  const raters = raterStats(data.ratings, data.salesPer1k);
  const weights = new Map(raters.map((r) => [r.rater_id, r.weight]));
  const videos = videoScores(data.ratings, weights);
  const nameOf = (id: string) => (id === data.me ? "You" : data.names.get(id) ?? "Owner");

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="review" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Expert review</h1>
      <ReviewTabs orgId={orgId} active="scores" />
      <p className="page-summary">
        <strong>{videos.length} video{videos.length === 1 ? "" : "s"}</strong> scored by {raters.length} expert{raters.length === 1 ? "" : "s"} · {data.ratings.length} ratings in all
      </p>

      {data.ratings.length === 0 ? (
        <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm">
          No ratings yet. Start in the <Link href={`/app/${orgId}/review/feed`} className="underline">Rating feed</Link>.
        </p>
      ) : (
        <>
          <section className="mt-6">
            <h2 className="text-lg font-semibold">Experts</h2>
            <p className="mt-1 max-w-3xl text-sm opacity-70">
              &ldquo;Matches sales&rdquo; compares each expert&apos;s &ldquo;would this sell&rdquo; ranking with real sales per 1,000 views, once they&apos;ve
              rated at least {FEED.minOverlapForAccuracy} videos with sales data (−1 = opposite, 0 = no link, 1 = perfect). Experts who match sales count
              up to twice as much in the combined score; until there&apos;s enough sales data, everyone counts the same.
            </p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="text-xs opacity-80">
                  <tr><th className="px-4 py-2">Expert</th><th className="px-4 py-2">Videos rated</th><th className="px-4 py-2">Comparisons</th><th className="px-4 py-2">Disagrees with others by</th><th className="px-4 py-2">Matches sales</th><th className="px-4 py-2">Counts as</th></tr>
                </thead>
                <tbody className="divide-y divide-current/10">
                  {raters.map((r) => (
                    <tr key={r.rater_id}>
                      <td className="px-4 py-2 font-medium">{nameOf(r.rater_id)}</td>
                      <td className="px-4 py-2 tabular-nums">{r.scores}</td>
                      <td className="px-4 py-2 tabular-nums">{r.pairs}</td>
                      <td className="px-4 py-2 tabular-nums">{r.disagreement === null ? "–" : `${r.disagreement} pts`}</td>
                      <td className="px-4 py-2 tabular-nums">{r.accuracy === null ? <span className="opacity-70">Not enough sales data ({r.overlap})</span> : r.accuracy}</td>
                      <td className="px-4 py-2 tabular-nums">{r.weight.toFixed(2)}×</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-10">
            <h2 className="text-lg font-semibold">Videos, best first</h2>
            <p className="mt-1 text-sm opacity-70">Combined &ldquo;would this sell&rdquo; (1–5), weighted by each expert&apos;s track record. A high spread means the experts disagree.</p>
            <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs opacity-80">
                  <tr><th className="px-4 py-2">Video</th><th className="px-4 py-2">Score</th><th className="px-4 py-2">Raters</th><th className="px-4 py-2">Spread</th><th className="px-4 py-2">Hook</th><th className="px-4 py-2">Head-to-head</th><th className="px-4 py-2">Flags</th><th className="px-4 py-2">Real sales /1k</th></tr>
                </thead>
                <tbody className="divide-y divide-current/10">
                  {videos.slice(0, 200).map((v) => {
                    const meta = data.videos.get(v.tiktok_id);
                    const sales = data.salesPer1k.get(v.tiktok_id);
                    return (
                      <tr key={v.tiktok_id}>
                        <td className="max-w-[260px] px-4 py-2">
                          <a href={`https://www.tiktok.com/@${meta?.creator ?? "tiktok"}/video/${v.tiktok_id}`} target="_blank" rel="noopener noreferrer" className="underline">
                            {meta?.creator ? `@${meta.creator}` : v.tiktok_id}
                          </a>
                          {meta?.caption && <p className="truncate text-xs opacity-70">{meta.caption}</p>}
                        </td>
                        <td className="px-4 py-2 font-semibold tabular-nums">{stars(v.weighted)}</td>
                        <td className="px-4 py-2 tabular-nums">{v.raters}</td>
                        <td className={`px-4 py-2 tabular-nums ${v.spread !== null && v.spread >= 1.2 ? "text-amber-800" : ""}`}>{v.spread === null ? "–" : v.spread.toFixed(1)}</td>
                        <td className="px-4 py-2 tabular-nums">{stars(v.hook)}</td>
                        <td className="px-4 py-2 tabular-nums">{v.comparisons ? `${v.wins} of ${v.comparisons}` : "–"}</td>
                        <td className="px-4 py-2 text-xs">{(Object.entries(v.flags) as [Flag, number][]).map(([f, n]) => `${FLAGS[f]} ×${n}`).join(", ") || "–"}</td>
                        <td className="px-4 py-2 tabular-nums">{sales === undefined ? "–" : usd(sales)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}

export default function ScoresPage(props: PageProps<"/app/[orgId]/review/scores">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading expert scores…</p>}>
        <Scores params={props.params} />
      </Suspense>
    </main>
  );
}
