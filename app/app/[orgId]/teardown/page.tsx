import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { THEMES } from "@/lib/teardown/schema";
import { headlineFindings, SELECT, type Finding } from "@/lib/teardown/compare";
import { AutoRefresh } from "../products/import/[importId]/auto-refresh";
import { requestTeardowns } from "./actions";

export const metadata = { title: "Creative teardown · Meravo" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 }).format(n);
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

type Run = { id: string; status: string; basis: "sales" | "engagement"; planned: number; done: number; failed: number; findings: Finding[]; cost_usd: number; error: string | null; created_at: string; completed_at: string | null };
type Card = { id: string; video_ref: string; creator: string | null; caption: string | null; views: number; gmv_usd: number; engagement_rate: number | null; cohort: "top" | "weak"; status: string; error: string | null; summary: string | null; duration_s: number | null; created_at: string };

function Findings({ findings, basis }: { findings: Finding[]; basis: "sales" | "engagement" }) {
  const head = headlineFindings(findings);
  const [best, weak] = basis === "sales" ? ["Best sellers", "Weaker"] : ["Most engaging", "Least engaging"];
  if (!head.length) {
    return <p className="mt-3 text-sm opacity-70">Not enough difference yet between the strongest and weaker videos to call out. More teardowns make this sharper.</p>;
  }
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {THEMES.map((t) => {
        const rows = head.filter((f) => f.theme === t.key);
        if (!rows.length) return null;
        return (
          <div key={t.key} className="rounded-xl border border-current/15 p-4">
            <h3 className="text-sm font-semibold uppercase tracking-[0.12em]">{t.label}</h3>
            <ul className="mt-3 space-y-3 text-sm">
              {rows.map((f) => (
                <li key={f.point}>
                  <p className="font-medium">{f.label}</p>
                  <p className="mt-0.5"><span className="text-emerald-800">{best}: {f.top}</span> <span className="opacity-60">·</span> <span className="opacity-75">{weak}: {f.weak}</span></p>
                  {f.small_sample && <p className="text-xs opacity-60">Small sample ({f.n_top} vs {f.n_weak} videos)</p>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

async function Teardowns({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const [{ data: org }, { data: runs }, { data: cards }, { count: videoCount }, { count: libraryCount }] = await Promise.all([
    supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("teardown_runs").select("id, status, basis, planned, done, failed, findings, cost_usd, error, created_at, completed_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(5),
    supabase.from("creative_teardowns").select("id, video_ref, creator, caption, views, gmv_usd, engagement_rate, cohort, status, error, summary, duration_s, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(80),
    supabase.from("shop_videos").select("video_ref", { count: "exact", head: true }).eq("org_id", orgId),
    supabase.from("content_collection_items").select("video_id", { count: "exact", head: true }).eq("org_id", orgId),
  ]);
  if (!org) notFound();
  const latest = (runs?.[0] ?? null) as Run | null;
  const working = latest?.status === "pending" || latest?.status === "running";
  const withFindings = ((runs ?? []) as Run[]).find((r) => r.status === "completed" && r.findings.length > 0) ?? null;

  // Newest teardown per video.
  const seen = new Set<string>();
  const list = ((cards ?? []) as Card[]).filter((c) => (seen.has(c.video_ref) ? false : (seen.add(c.video_ref), true)));
  const done = list.filter((c) => c.status === "completed");
  const ids = done.map((c) => c.id);
  const { data: firstFrames } = ids.length
    ? await supabase.from("teardown_frames").select("teardown_id, storage_path").in("teardown_id", ids).eq("n", 0)
    : { data: [] };
  const paths = (firstFrames ?? []).map((f) => f.storage_path as string);
  // The demo brand's frames are sample illustrations shipped with the site; real brands get signed links.
  const { data: signed } = paths.length && !org.is_demo ? await supabase.storage.from("teardown-frames").createSignedUrls(paths, 3600) : { data: [] };
  const urlOf = new Map<string, string>();
  if (org.is_demo) for (const f of firstFrames ?? []) urlOf.set(f.teardown_id as string, `/demo/teardown/${f.teardown_id}/0.jpg`);
  for (const f of firstFrames ?? []) {
    const s = (signed ?? []).find((x) => x.path === f.storage_path);
    if (s?.signedUrl) urlOf.set(f.teardown_id as string, s.signedUrl);
  }

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="teardown" />
      <div className="mt-6">
        <h1 className="text-3xl font-semibold tracking-tight">Creative teardown</h1>
        <p className="mt-2 max-w-3xl text-sm opacity-70">
          Your best-selling TikTok Shop videos, broken down second by second, and compared with your weaker ones. Six themes, each
          with specific points tied to the exact second they happen: {THEMES.map((t) => t.label.toLowerCase()).join(", ")}.
        </p>
      </div>

      <section className="mt-8 rounded-xl border border-current/15 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold">Break down your videos</h2>
            <p className="mt-1 text-sm opacity-70">
              Picks your {SELECT.top} best sellers and {SELECT.weak} weaker videos with real reach, from your latest TikTok Shop video export.
              No export yet? It uses the public videos in your Content library instead, ranked by reach and engagement rather than sales.
              Each video is downloaded, analysed by AI and deleted within minutes. Only the written breakdown and a few still frames are
              kept, privately for your brand. About 10 cents a video, inside your monthly AI budget. Videos broken down in the last {SELECT.refreshDays} days are skipped.
            </p>
          </div>
          {org.is_demo ? (
            <p className="text-sm opacity-70">Switched off in the demo.</p>
          ) : !videoCount && !libraryCount ? (
            <div className="flex flex-col gap-2">
              <Link href={`/app/${orgId}/briefs`} className="secondary-button">Upload your video export</Link>
              <Link href={`/app/${orgId}/library`} className="text-sm underline">or collect public videos first</Link>
            </div>
          ) : (
            <ActionForm action={requestTeardowns.bind(null, orgId)}>
              <button disabled={working} className="primary-button">{working ? "Breaking down…" : "Break down my top videos"}</button>
            </ActionForm>
          )}
        </div>
        {working && latest && (
          <p className="mt-4 text-sm" role="status">
            {latest.planned ? `${latest.done + latest.failed} of ${latest.planned} videos done…` : "Choosing videos and fetching them…"} Each takes about a minute.
          </p>
        )}
        {latest?.status === "failed" && <p className="mt-4 text-sm text-red-700">The last breakdown didn&apos;t finish: {latest.error}</p>}
        {latest?.status === "blocked" && <p className="mt-4 text-sm text-amber-700">Paused: {latest.error}</p>}
        {latest?.status === "completed" && latest.planned === 0 && <p className="mt-4 text-sm opacity-70">Nothing new to break down: your top videos were all done recently.</p>}
      </section>

      <section className="mt-8">
        <h2 className="text-2xl font-semibold">{withFindings?.basis === "engagement" ? "What the most-engaging videos do differently" : "What your best sellers do differently"}</h2>
        {withFindings?.basis === "engagement" && (
          <p className="mt-1 text-sm text-amber-800">Ranked by public reach and engagement, not sales. Upload your TikTok Shop video export to rank by what sold.</p>
        )}
        {withFindings ? <Findings findings={withFindings.findings} basis={withFindings.basis} /> : (
          <p className="mt-3 text-sm opacity-70">Appears after your first breakdown. These findings also go into your weekly briefs.</p>
        )}
      </section>

      {list.length > 0 && (
        <section className="mt-10">
          <h2 className="text-2xl font-semibold">Videos</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((c) => (
              <li key={c.id} className="overflow-hidden rounded-xl border border-current/15">
                <Link href={`/app/${orgId}/teardown/${c.id}`} className="flex gap-4 p-4 hover:bg-current/5">
                  <div className="h-28 w-16 shrink-0 overflow-hidden rounded bg-current/10">
                    {urlOf.get(c.id) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={urlOf.get(c.id)} alt="" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 text-sm">
                    <p className={`text-xs font-semibold uppercase tracking-[0.12em] ${c.cohort === "top" ? "text-emerald-800" : "opacity-60"}`}>{c.engagement_rate !== null && Number(c.gmv_usd) === 0 ? (c.cohort === "top" ? "Most engaging" : "Least engaging") : c.cohort === "top" ? "Best seller" : "Weaker video"}</p>
                    <p className="mt-1 truncate font-medium">{c.creator ? `@${c.creator}` : "Unknown creator"}</p>
                    <p className="truncate opacity-70">{c.caption ?? ""}</p>
                    <p className="mt-1 tabular-nums">
                      {c.engagement_rate !== null && Number(c.gmv_usd) === 0
                        ? `${compact(Number(c.views))} views · ${(Number(c.engagement_rate) * 100).toFixed(1)}% engagement`
                        : `${usd(Number(c.gmv_usd))} · ${compact(Number(c.views))} views · ${Number(c.views) ? usd((Number(c.gmv_usd) / Number(c.views)) * 1000) : "–"}/1k`}
                    </p>
                    {c.status === "running" && <p className="mt-1 text-xs opacity-70">Breaking down…</p>}
                    {c.status === "failed" && <p className="mt-1 text-xs text-amber-700">{c.error}</p>}
                    {c.status === "completed" && c.summary && <p className="mt-1 line-clamp-2 text-xs opacity-80">{c.summary}</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function TeardownPage(props: PageProps<"/app/[orgId]/teardown">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading teardowns…</p>}>
        <Teardowns params={props.params} />
      </Suspense>
    </main>
  );
}

