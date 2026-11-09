import { Suspense } from "react";
import { Status } from "@/components/status";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { WriteBriefForm } from "../../briefs/write-brief-form";
import { fmtSec, formatValue, THEMES, type ThemeKey, type ThemeResult } from "@/lib/teardown/schema";
import { tiktokUrl } from "@/lib/teardown/compare";
import { kindLabel } from "@/lib/teardown/side-by-side";
import { PerK } from "@/components/per-k";

export const metadata = { title: "Teardown · Meravo" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 }).format(n);
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Beat = { start: number; end: number; visual: string; spoken: string | null; on_screen_text: string | null; sound: string | null; key_frame: boolean };
type Row = {
  id: string; tiktok_id: string | null; ad_id: string | null; creator: string | null; caption: string | null; views: number; gmv_usd: number; engagement_rate: number | null; cohort: "top" | "weak" | "picked"; competitor_id: string | null;
  status: string; error: string | null; duration_s: number | null; transcript: string | null; beats: Beat[];
  themes: Record<ThemeKey, ThemeResult>; summary: string | null; copy_this: string[]; created_at: string;
};

async function Detail({ params }: { params: Promise<{ orgId: string; teardownId: string }> }) {
  const { orgId, teardownId } = await params;
  if (!UUID.test(teardownId)) notFound();
  const supabase = await createClient();
  const [{ data: org }, { data: t }, { data: frames }, { data: products }] = await Promise.all([
    supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("creative_teardowns").select("id, tiktok_id, ad_id, competitor_id, creator, caption, views, gmv_usd, engagement_rate, cohort, status, error, duration_s, transcript, beats, themes, summary, copy_this, created_at").eq("id", teardownId).eq("org_id", orgId).maybeSingle(),
    supabase.from("teardown_frames").select("n, at_s, storage_path").eq("teardown_id", teardownId).order("n"),
    supabase.from("products").select("id, name").eq("org_id", orgId).order("name").limit(200),
  ]);
  if (!org || !t) notFound();
  const row = t as Row;
  const paths = (frames ?? []).map((f) => f.storage_path as string);
  // The demo brand's frames are sample illustrations shipped with the site; real brands get signed links.
  const { data: signed } = paths.length && !org.is_demo ? await supabase.storage.from("teardown-frames").createSignedUrls(paths, 3600) : { data: [] };
  const stills = (frames ?? []).map((f) => ({
    at: Number(f.at_s),
    url: org.is_demo ? `/demo/teardown/${teardownId}/${f.n}.jpg` : (signed ?? []).find((s) => s.path === f.storage_path)?.signedUrl ?? null,
  }));
  const views = Number(row.views);
  const gmv = Number(row.gmv_usd);
  const publicMode = row.engagement_rate !== null && gmv === 0;
  const { data: ad } = row.ad_id ? await supabase.from("top_ads").select("brand_name, likes, details_url").eq("id", row.ad_id).maybeSingle() : { data: null };

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="teardown" />
      <p className="mt-4 text-sm"><Link href={`/app/${orgId}/teardown`} className="underline">All teardowns</Link></p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold"><Status tone={row.competitor_id ? "info" : row.cohort === "top" ? "good" : row.cohort === "picked" ? "accent" : "neutral"}>{row.competitor_id ? "Competitor video" : kindLabel(row)}</Status></p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{row.creator ? `@${row.creator}` : "Unknown creator"}</h1>
          {row.caption && <p className="mt-1 max-w-3xl text-sm opacity-70">{row.caption}</p>}
          <p className="mt-2 text-sm tabular-nums">
            {row.ad_id
              ? `TikTok ad${ad?.likes ? ` · ${compact(Number(ad.likes))} likes` : ""} (TikTok Creative Center)`
              : publicMode
              ? `${compact(views)} views · ${(Number(row.engagement_rate) * 100).toFixed(1)}% engagement (public data, no sales)`
              : <>{usd(gmv)} sales · {compact(views)} views · <PerK value={views ? (gmv / views) * 1000 : null} size="sm" /></>}
            {row.duration_s ? ` · ${fmtSec(Number(row.duration_s))} long` : ""}
          </p>
        </div>
        {org.is_demo ? (
          <p className="text-sm opacity-70">Sample video: frames are illustrations.</p>
        ) : row.tiktok_id ? (
          <a href={tiktokUrl(row.tiktok_id, row.creator)} target="_blank" rel="noopener noreferrer" className="secondary-button">Watch on TikTok ↗</a>
        ) : ad?.details_url ? (
          <a href={ad.details_url} target="_blank" rel="noopener noreferrer" className="secondary-button">See in Creative Center ↗</a>
        ) : null}
      </div>

      {row.status !== "completed" ? (
        <p className="mt-8 rounded-xl border border-current/15 p-5 text-sm">{row.status === "running" ? "Breaking this video down…" : `This breakdown didn't finish: ${row.error ?? "unknown error"}`}</p>
      ) : (
        <>
          {stills.length > 0 && (
            <section className="mt-8" aria-label="Key frames">
              <ol className="flex gap-3 overflow-x-auto pb-2">
                {stills.map((s) => (
                  <li key={s.at} className="w-28 shrink-0">
                    <div className="aspect-[9/16] overflow-hidden rounded-lg bg-current/10">
                      {s.url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.url} alt={`Frame at ${fmtSec(s.at)}`} className="h-full w-full object-cover" />
                      )}
                    </div>
                    <p className="mt-1 text-center text-xs tabular-nums opacity-70">{fmtSec(s.at)}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {row.summary && <p className="mt-6 max-w-3xl text-[15px]">{row.summary}</p>}
          {row.copy_this.length > 0 && (
            <section className="mt-6 rounded-xl border border-current/15 p-5">
              <h2 className="text-lg font-semibold">Worth copying</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{row.copy_this.map((c) => <li key={c}>{c}</li>)}</ul>
            </section>
          )}

          <section className="mt-8 grid gap-4 lg:grid-cols-2">
            {THEMES.map((theme) => {
              const r = row.themes?.[theme.key];
              if (!r) return null;
              return (
                <div key={theme.key} className="rounded-xl border border-current/15 p-5">
                  <h2 className="text-lg font-semibold">{theme.label}</h2>
                  <p className="text-xs opacity-60">{theme.question}</p>
                  <dl className="mt-3 divide-y divide-current/10 text-sm">
                    {theme.attrs.map((a) => {
                      const ev = (r.evidence ?? []).filter((e) => e.point === a.key);
                      return (
                        <div key={a.key} className="grid grid-cols-[1fr_auto] gap-x-4 py-2">
                          <dt className="opacity-80">{a.label}</dt>
                          <dd className="text-right font-medium">{formatValue(a, r[a.key])}</dd>
                          {ev.length > 0 && (
                            <dd className="col-span-2 mt-0.5 text-xs opacity-60">
                              {ev.slice(0, 3).map((e) => `${fmtSec(e.at)} ${e.what}`).join(" · ")}
                            </dd>
                          )}
                        </div>
                      );
                    })}
                  </dl>
                </div>
              );
            })}
          </section>

          <section className="mt-8">
            <h2 className="text-lg font-semibold">Second by second</h2>
            <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="text-xs opacity-60">
                  <tr><th className="px-4 py-2">When</th><th className="px-4 py-2">On screen</th><th className="px-4 py-2">Said</th><th className="px-4 py-2">Text</th><th className="px-4 py-2">Sound</th></tr>
                </thead>
                <tbody className="divide-y divide-current/10">
                  {row.beats.map((b, i) => (
                    <tr key={i} className={b.key_frame ? "bg-current/[0.03]" : ""}>
                      <td className="whitespace-nowrap px-4 py-2 tabular-nums">{fmtSec(b.start)}–{fmtSec(b.end)}</td>
                      <td className="px-4 py-2">{b.visual}</td>
                      <td className="px-4 py-2 opacity-80">{b.spoken ?? ""}</td>
                      <td className="px-4 py-2 opacity-80">{b.on_screen_text ?? ""}</td>
                      <td className="px-4 py-2 opacity-70">{b.sound ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {row.transcript && (
            <details className="mt-6 rounded-xl border border-current/15 p-5">
              <summary className="cursor-pointer font-medium">Full transcript</summary>
              <p className="mt-3 whitespace-pre-wrap text-sm opacity-80">{row.transcript}</p>
            </details>
          )}
          <WriteBriefForm orgId={orgId} teardownIds={[row.id]} products={(products ?? []) as { id: string; name: string }[]} isDemo={Boolean(org.is_demo)} />
          <p className="mt-6 text-xs opacity-60">
            Every point above is tied to a moment in the video; points the AI couldn&apos;t tie to a moment were removed. The downloaded copy was
            deleted after this breakdown. Frames are kept privately for your brand.
          </p>
        </>
      )}
    </>
  );
}

export default function TeardownDetailPage(props: PageProps<"/app/[orgId]/teardown/[teardownId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading the breakdown…</p>}>
        <Detail params={props.params} />
      </Suspense>
    </main>
  );
}
