import { Suspense } from "react";
import { Status } from "@/components/status";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { ActionForm } from "@/components/action-form";
import { inputClass } from "@/lib/ui";
import { collectMonthlyCapUsd, PRICE_PER_RESULT_USD } from "@/lib/content/apify";
import { TAXONOMY } from "@/lib/content/tags";
import { SellScoreChip } from "@/components/sell-score";
import { rankBySell, sellScore } from "@/lib/market/score";
import { isSkincare } from "@/lib/market/patterns";
import { scoreEvidence } from "@/lib/market/client-data";
import { feedCostEstimate, feedPlan, rankVideos, suggestTags, TABS, type FeedPurpose, type Tab } from "@/lib/discover/discover";
import { refreshTopContentNow, saveTopContentSettings } from "./actions";
import { TikTokPlayer } from "./video-card";
import { breakDownPicked } from "../teardown/actions";

export const metadata = { title: "Top content · Meravo" };

const compact = (n: number | null | undefined) =>
  n === null || n === undefined ? "–" : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Number(n));
const pct = (n: number | null) => (n === null ? "–" : `${(Number(n) * 100).toFixed(1)}%`);
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "–");
const HOOKS = TAXONOMY.hook_type as Record<string, string>;
const FORMATS = TAXONOMY.format as Record<string, string>;
const REGIONS = ["US", "CA", "GB", "AU", "DE", "FR", "MX", "JP"];

type Collection = { id: string; purpose: FeedPurpose; status: string; error: string | null; terms: string[]; created_at: string; completed_at: string | null };
type Video = {
  id: string; external_id: string; url: string; caption: string | null; author_handle: string | null; author_followers: number | null;
  views: number | null; likes: number | null; saves: number | null; shares: number | null; engagement_rate: number | null;
  posted_at: string | null; duration_s: number | null; has_shop_product: boolean | null; is_ad: boolean | null; cover_url: string | null;
  content_video_tags: VideoTags[] | VideoTags | null;
};
type VideoTags = { hook_type: string | null; format: string | null; demo_style: string | null; cta: string | null };
type Ad = {
  id: string; external_id: string; brand_name: string | null; title: string | null; likes: number | null; comments: number | null; shares: number | null;
  ctr_score: number | null; cost_tier: number | null; duration_s: number | null; landing_page: string | null; details_url: string | null;
  video_path: string | null; cover_path: string | null;
};
const tagOf = (v: Video) => (Array.isArray(v.content_video_tags) ? v.content_video_tags[0] : v.content_video_tags) ?? null;
const host = (u: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, "") : null; } catch { return null; } };

async function TopContent({ params, searchParams }: { params: Promise<{ orgId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { orgId } = await params;
  const sp = await searchParams;
  const tab: Tab = sp.tab === "trending" || sp.tab === "ads" ? sp.tab : "category";
  const days = sp.days === "7" ? 7 : sp.days === "all" ? null : 30;
  const shopOnly = sp.shop === "1";
  const hook = typeof sp.hook === "string" && sp.hook in HOOKS ? sp.hook : null;
  const bySell = sp.sort === "sell";

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const [{ data: org }, { data: role }, { data: settings }, { data: cats }, { data: cols }] = await Promise.all([
    supabase.from("organizations").select("name, is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
    supabase.from("discover_settings").select("enabled, category_tags, ad_keyword, region, last_refresh_at").eq("org_id", orgId).maybeSingle(),
    supabase.from("products").select("name, category").eq("org_id", orgId).limit(50),
    supabase.from("content_collections").select("id, purpose, status, error, terms, created_at, completed_at").eq("org_id", orgId)
      .neq("purpose", "manual").order("created_at", { ascending: false }).limit(24),
  ]);
  if (!org) notFound();
  const isOwner = role?.role === "owner";
  const collections = (cols ?? []) as Collection[];
  const latestDone = (p: FeedPurpose) => collections.find((c) => c.purpose === p && c.status === "completed") ?? null;
  const running = collections.some((c) => ["pending", "running"].includes(c.status));
  const problems = collections.filter((c) => ["failed", "blocked"].includes(c.status) && collections.find((x) => x.purpose === c.purpose) === c);
  const suggested = suggestTags((cats ?? []).map((c) => c.category as string | null).filter((c): c is string => !!c));
  const weeklyCost = feedCostEstimate(feedPlan({ category_tags: settings?.category_tags ?? [], ad_keyword: settings?.ad_keyword ?? null }, suggested, ["a", "b", "c", "d", "e"]), PRICE_PER_RESULT_USD.standard);

  // The tab's content.
  let videos: (Video & { matched_term: string | null })[] = [];
  let evidence: Awaited<ReturnType<typeof scoreEvidence>> = { brand: [], market: [] };
  const scoreOf = (v: Video) => { const t = tagOf(v); return sellScore({ hook_type: t?.hook_type, format: t?.format, demo_style: t?.demo_style, cta: t?.cta }, evidence.brand, evidence.market); };
  let ads: (Ad & { source: string; rank: number; video: string | null; cover: string | null })[] = [];
  const sources = TABS[tab].purposes.map(latestDone).filter((c): c is Collection => c !== null);
  if (tab !== "ads" && sources[0]) {
    const { data } = await supabase.from("content_collection_items")
      .select("matched_term, content_videos(id, external_id, url, caption, author_handle, author_followers, views, likes, saves, shares, engagement_rate, posted_at, duration_s, has_shop_product, is_ad, cover_url, content_video_tags(hook_type, format, demo_style, cta))")
      .eq("collection_id", sources[0].id).limit(400);
    const cutoff = days ? Date.parse(new Date().toISOString()) - days * 86_400_000 : null;
    const pool = rankVideos(((data ?? []) as unknown as { matched_term: string | null; content_videos: Video | null }[])
      .filter((r) => r.content_videos)
      .map((r) => ({ ...r.content_videos!, matched_term: r.matched_term }))
      .filter((v) => !cutoff || (v.posted_at && Date.parse(v.posted_at) >= cutoff))
      .filter((v) => !shopOnly || v.has_shop_product)
      .filter((v) => !hook || tagOf(v)?.hook_type === hook));
    // "Will this sell?" from each video's style (Step 47 score): the brand's own sales first, skincare patterns next.
    if (pool.length) evidence = await scoreEvidence(supabase, orgId, (cats ?? []).some((c) => isSkincare(c.category as string | null, c.name as string | null)));
    videos = (bySell ? rankBySell(pool, scoreOf) : pool).slice(0, 60);
  }
  if (tab === "ads" && sources.length) {
    const { data } = await supabase.from("top_ad_items")
      .select("collection_id, rank, top_ads(id, external_id, brand_name, title, likes, comments, shares, ctr_score, cost_tier, duration_s, landing_page, details_url, video_path, cover_path)")
      .in("collection_id", sources.map((s) => s.id)).order("rank").limit(100);
    const label = new Map(sources.map((s) => [s.id, s.purpose === "feed_ads_all" ? "All industries" : `“${s.terms[0]}”`]));
    const seen = new Set<string>();
    const rows = ((data ?? []) as unknown as { collection_id: string; rank: number; top_ads: Ad | null }[])
      .filter((r) => r.top_ads && !seen.has(r.top_ads.id) && seen.add(r.top_ads.id));
    const paths = rows.flatMap((r) => [r.top_ads!.video_path, r.top_ads!.cover_path]).filter((p): p is string => !!p);
    const signed = new Map<string, string>();
    if (paths.length) {
      const { data: urls } = await supabase.storage.from("top-ad-videos").createSignedUrls(paths, 3600);
      for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
    }
    ads = rows.map((r) => ({ ...r.top_ads!, source: label.get(r.collection_id) ?? "", rank: r.rank,
      video: r.top_ads!.video_path ? signed.get(r.top_ads!.video_path) ?? null : null, cover: r.top_ads!.cover_path ? signed.get(r.top_ads!.cover_path) ?? null : null }))
      .sort((a, b) => Number(b.likes ?? 0) - Number(a.likes ?? 0));
  }

  // Already broken down? Link to it instead of offering the button again.
  const refs = [...videos.map((v) => v.external_id), ...ads.map((a) => `a${a.external_id}`)];
  const { data: tds } = refs.length && !org.is_demo
    ? await supabase.from("creative_teardowns").select("id, video_ref, status").eq("org_id", orgId).in("video_ref", refs).in("status", ["completed", "running"]).order("created_at", { ascending: false })
    : { data: [] };
  const broken = new Map<string, { id: string; status: string }>();
  for (const t of tds ?? []) if (!broken.has(t.video_ref as string)) broken.set(t.video_ref as string, { id: t.id as string, status: t.status as string });
  const canPick = !org.is_demo;

  const base = `/app/${orgId}/discover`;
  const href = (p: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const merged = { tab, days: days === null ? "all" : String(days), shop: shopOnly ? "1" : null, hook, sort: bySell ? "sell" : null, ...p };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "tab" && v === "category") && !(k === "days" && v === "30")) q.set(k, v);
    return `${base}${q.size ? `?${q}` : ""}`;
  };
  const pickAction = breakDownPicked.bind(null, orgId, base);
  const picker = (ref: string, value: string | null) => {
    const b = broken.get(ref);
    if (b) return <p className="mt-1 text-xs"><Link href={`/app/${orgId}/teardown/${b.id}`} className="font-medium underline">{b.status === "running" ? "Breaking down…" : "See the breakdown →"}</Link></p>;
    if (!canPick || !value) return null;
    return (
      <p className="mt-1 flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1"><input type="checkbox" name="pick" value={value} /> Pick</label>
        <button name="only" value={value} className="font-medium underline">Break this down</button>
      </p>
    );
  };
  const pickBar = canPick && (
    <div className="sticky bottom-3 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-current/15 bg-[var(--background,white)] p-3 text-sm">
      <span className="opacity-80">Tick up to 4 videos, then break them down together (about 10 cents each, from your AI budget). Then compare them side by side.</span>
      <button className="primary-button">Break down the ticked videos</button>
    </div>
  );
  const likely = videos.filter((v) => (scoreOf(v).multiplier ?? 0) > 1).length;
  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-sm ${active ? "border-current bg-current/10 font-semibold" : "border-current/20 opacity-80"}`;

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="discover" />
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Top content</h1>
      <p className="page-summary">
        {sources.length === 0 ? "The most-viewed recent TikTok videos and top ads in your category."
          : tab === "ads" ? <><strong>{ads.length} top ad{ads.length === 1 ? "" : "s"}</strong> from TikTok Creative Center this week</>
          : <><strong>{videos.length} video{videos.length === 1 ? "" : "s"}</strong> shown · <strong>{likely}</strong> predicted to sell above average</>}
      </p>
      <details className="mt-2 text-sm"><summary className="text-sm underline">How this works</summary>
        <p className="mt-1 max-w-3xl opacity-80">Public data, so &ldquo;top&rdquo; means most viewed or liked, not best selling.</p>
      </details>
      {sp.saved && <p className="mt-4 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-4 py-2 text-sm">Settings saved.</p>}
      {(sp.refreshing || running) && <p className="mt-4 rounded-lg border border-current/20 bg-current/5 px-4 py-2 text-sm">Refreshing: new content appears here in about 10–20 minutes. Reload to check.</p>}
      {problems.map((p) => <p key={p.id} className="mt-2 rounded-lg border border-amber-600/40 bg-amber-500/10 px-4 py-2 text-sm">Last refresh of {p.purpose.startsWith("feed_ads") ? "top ads" : "videos"} didn&apos;t finish: {p.error ?? "unknown reason"}</p>)}

      <details className="mt-6 rounded-xl border border-current/15 p-4" open={!settings}>
        <summary className="cursor-pointer font-medium">
          Weekly refresh: {settings?.enabled ? `on (Mondays)${settings.last_refresh_at ? `, last ${day(settings.last_refresh_at)}` : ""}` : "off"}
        </summary>
        {org.is_demo ? <p className="mt-2 text-sm opacity-80">The demo brand doesn&apos;t collect data.</p> : isOwner ? (
          <>
            <ActionForm action={saveTopContentSettings.bind(null, orgId)} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="enabled" defaultChecked={settings?.enabled ?? false} />
                <span>Refresh every Monday (about ${weeklyCost.toFixed(2)} a week from your ${collectMonthlyCapUsd().toFixed(0)}/month collection budget)</span></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Your category hashtags (up to 5)</span>
                <input name="category_tags" className={inputClass} defaultValue={(settings?.category_tags?.length ? settings.category_tags : suggested).map((t: string) => `#${t}`).join(", ")} />
                <span className="text-xs opacity-75">Suggested from your products. Example: #skincare, #lipoil</span></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Ad keyword</span>
                <input name="ad_keyword" maxLength={40} className={inputClass} defaultValue={settings?.ad_keyword ?? ""} placeholder={suggested[0]} />
                <span className="text-xs opacity-75">Finds TikTok&apos;s top ads for this word. Blank = your first hashtag.</span></label>
              <label className="flex flex-col gap-1"><span className="font-medium">Country</span>
                <select name="region" defaultValue={settings?.region ?? "US"} className={inputClass}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select></label>
              <div className="sm:col-span-2"><button className="secondary-button">Save</button></div>
            </ActionForm>
            {settings && (
              <ActionForm action={refreshTopContentNow.bind(null, orgId)} className="mt-3">
                <button className="secondary-button" disabled={running}>Refresh now</button>
              </ActionForm>
            )}
          </>
        ) : <p className="mt-2 text-sm opacity-80">A brand owner chooses the hashtags and switches the weekly refresh on.</p>}
      </details>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Top content tabs">
        {(Object.keys(TABS) as Tab[]).map((t) => <Link key={t} href={href({ tab: t })} className={chip(tab === t)}>{TABS[t].label}</Link>)}
      </nav>
      {tab !== "ads" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {([["7", "Last 7 days"], ["30", "Last 30 days"], ["all", "Any time"]] as const).map(([k, l]) =>
            <Link key={k} href={href({ days: k })} className={chip((days === null ? "all" : String(days)) === k)}>{l}</Link>)}
          <Link href={href({ shop: shopOnly ? null : "1" })} className={chip(shopOnly)}>Sells a product</Link>
          <Link href={href({ sort: bySell ? null : "sell" })} className={chip(bySell)}>Likely to sell first</Link>
          <form action={base} className="flex items-center gap-2">
            <input type="hidden" name="tab" value={tab} />
            {days !== 30 && <input type="hidden" name="days" value={days === null ? "all" : String(days)} />}
            {shopOnly && <input type="hidden" name="shop" value="1" />}
            {bySell && <input type="hidden" name="sort" value="sell" />}
            <select name="hook" defaultValue={hook ?? ""} className={`${inputClass} py-1`} aria-label="Hook type">
              <option value="">Any hook</option>{Object.entries(HOOKS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button className="secondary-button">Filter</button>
          </form>
        </div>
      )}

      {sources.length === 0 ? (
        <p className="mt-8 text-sm opacity-80">
          {org.is_demo
            ? "The demo brand doesn't collect public data. In your own brand, an owner switches on the weekly refresh above, and every Monday this fills with the most-viewed recent videos in your category, across TikTok, and TikTok's own top ads, each with a “Will this sell?” score and a “Break this down” button."
            : `Nothing here yet. ${isOwner ? "Save the settings above and click Refresh now (or wait for Monday)." : "Ask a brand owner to switch the weekly refresh on."}`}
        </p>
      ) : tab !== "ads" ? (
        <>
          <p className="mt-4 text-xs opacity-75">
            From {sources[0].terms.map((t) => `#${t}`).join(", ")} · collected {day(sources[0].completed_at)} · {videos.length} shown, {bySell ? "most likely to sell first (predicted from each video's style)" : "most viewed first"}.
            {tab === "trending" && " Includes this week's trending hashtags from TikTok Creative Center."}
          </p>
          {videos.length === 0 && <p className="mt-4 text-sm opacity-80">No videos match these filters.</p>}
          <ActionForm action={pickAction} className="mt-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {videos.map((v) => {
              const t = tagOf(v);
              return (
                <article key={v.id} className="flex flex-col text-sm">
                  <div className="aspect-[9/16] w-full overflow-hidden rounded-2xl bg-black">
                    {/^\d{15,22}$/.test(v.external_id)
                      ? <TikTokPlayer tiktokId={v.external_id} cover={v.cover_url} title={v.caption?.slice(0, 80) ?? "TikTok video"} />
                      : <a href={v.url} target="_blank" rel="noreferrer" className="flex h-full items-center justify-center text-white">Open on TikTok</a>}
                  </div>
                  <p className="mt-2 font-medium">@{v.author_handle ?? "creator"} <span className="font-normal opacity-70">· {compact(v.author_followers)} followers</span></p>
                  <p className="opacity-80">{compact(v.views)} views · {pct(v.engagement_rate)} engagement · {compact(v.saves)} saves</p>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {t?.hook_type && <Status tone="neutral">{HOOKS[t.hook_type] ?? t.hook_type}</Status>}
                    {t?.format && <Status tone="neutral">{FORMATS[t.format] ?? t.format}</Status>}
                    {v.has_shop_product && <Status tone="good">Sells a product</Status>}
                    {v.is_ad && <Status tone="warn">Ad</Status>}
                  </p>
                  <SellScoreChip score={scoreOf(v)} />
                  {v.caption && <p className="mt-1 line-clamp-2 text-xs opacity-75">{v.caption}</p>}
                  {picker(v.external_id, `v:${v.id}`)}
                  <p className="mt-1 text-xs opacity-60">{day(v.posted_at)}{v.duration_s ? ` · ${Math.round(Number(v.duration_s))}s` : ""}{v.matched_term ? ` · via #${v.matched_term.replace(/^#/, "")}` : ""} · <a href={v.url} target="_blank" rel="noreferrer" className="underline">TikTok</a> · <Link href={`/app/${orgId}/library/${v.id}`} className="underline">Details</Link></p>
                </article>
              );
            })}
          </div>
          {videos.length > 0 && pickBar}
          </ActionForm>
        </>
      ) : (
        <>
          <p className="mt-4 text-xs opacity-75">
            TikTok Creative Center&apos;s most-liked ads this week ({sources.map((s) => (s.purpose === "feed_ads_all" ? "all industries" : `“${s.terms[0]}”`)).join(" and ")}).
            &ldquo;Click score&rdquo; is TikTok&apos;s 0–1 rating, not a real click rate. Videos are kept for 14 days.
          </p>
          <ActionForm action={pickAction} className="mt-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {ads.map((a) => (
              <article key={a.id} className="flex flex-col text-sm">
                <div className="aspect-[9/16] w-full overflow-hidden rounded-2xl bg-black">
                  {a.video
                    ? <video src={a.video} poster={a.cover ?? undefined} controls preload="none" playsInline className="h-full w-full object-cover" />
                    : <div className="flex h-full items-center justify-center p-4 text-center text-xs text-white/80">{a.title ?? "Video not kept"}</div>}
                </div>
                <p className="mt-2 font-medium">{a.brand_name ?? "Advertiser"}</p>
                <p className="opacity-80">{compact(a.likes)} likes · click score {a.ctr_score === null ? "–" : Number(a.ctr_score).toFixed(2)}{a.cost_tier !== null ? ` · spend tier ${a.cost_tier}/5` : ""}</p>
                {a.title && <p className="mt-1 line-clamp-2 text-xs opacity-75">{a.title}</p>}
                {picker(`a${a.external_id}`, a.video ? `a:${a.id}` : null)}
                <p className="mt-1 text-xs opacity-60">
                  {a.source}{a.duration_s ? ` · ${Math.round(Number(a.duration_s))}s` : ""}{host(a.landing_page) ? ` · goes to ${host(a.landing_page)}` : ""}
                  {a.details_url && <> · <a href={a.details_url} target="_blank" rel="noreferrer" className="underline">Creative Center</a></>}
                </p>
              </article>
            ))}
          </div>
          {ads.some((a) => a.video) && pickBar}
          </ActionForm>
        </>
      )}
    </>
  );
}

export default function TopContentPage(props: PageProps<"/app/[orgId]/discover">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading top content…</p>}>
        <TopContent params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
