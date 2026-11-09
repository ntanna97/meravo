import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { AutoRefresh } from "../products/import/[importId]/auto-refresh";
import { collectMonthlyCapUsd } from "@/lib/content/apify";
import { CollectionForm } from "./collection-form";
import { WhatWorks } from "./what-works";
import { ActionForm } from "@/components/action-form";
import { startTagging } from "./actions";
import { label, PATTERN_DIMENSIONS } from "@/lib/content/tags";
import { VideoThumb } from "@/components/video-thumb";

export const metadata = { title: "Content library · Meravo" };

const compact = (n: number | null) =>
  n === null
    ? "–"
    : new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(n);
const pct = (n: number | null) =>
  n === null ? "–" : `${(Number(n) * 100).toFixed(1)}%`;

const SORTS = {
  er: { col: "engagement_rate", label: "Engagement rate" },
  views: { col: "views", label: "Views" },
  saves: { col: "saves", label: "Saves" },
  recent: { col: "posted_at", label: "Newest" },
} as const;

const STATUS: Record<string, string> = {
  pending: "Queued for collection…",
  running: "Collecting… (usually 1–5 minutes)",
  completed: "Done",
  failed: "Failed",
  blocked: "Over budget",
};

type Video = {
  id: string;
  url: string;
  caption: string | null;
  author_handle: string | null;
  cover_url: string | null;
  author_followers: number | null;
  views: number | null;
  saves: number | null;
  engagement_rate: number | null;
  posted_at: string | null;
  duration_s: number | null;
  has_shop_product: boolean | null;
  is_ad: boolean | null;
  transcript: string | null;
  content_video_tags: {
    hook_type: string | null;
    format: string | null;
  } | null;
};

async function Library({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId } = await params;
  const sp = await searchParams;
  const selected = typeof sp.c === "string" ? sp.c : null;
  const sortKey = (
    typeof sp.sort === "string" && sp.sort in SORTS ? sp.sort : "er"
  ) as keyof typeof SORTS;
  const dim = (
    typeof sp.dim === "string" && sp.dim in PATTERN_DIMENSIONS
      ? sp.dim
      : "hook_type"
  ) as keyof typeof PATTERN_DIMENSIONS;
  const expertOnly = sp.expert === "1";
  const supabase = await createClient();

  const monthStart = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
  ).toISOString();
  const [
    { data: org, error: orgError },
    { data: collections, error: collectionsError },
    { data: spend, error: spendError },
  ] = await Promise.all([
    supabase
      .from("organizations")
      .select("id, name, is_demo")
      .eq("id", orgId)
      .maybeSingle(),
    supabase
      .from("content_collections")
      .select(
        "id, name, status, found_count, new_count, cost_usd, error, created_at, depth",
      )
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("cost_ledger")
      .select("cost_usd")
      .eq("org_id", orgId)
      .eq("provider", "apify")
      .gte("created_at", monthStart),
  ]);
  const { data: tagRuns, error: tagRunsError } = await supabase
    .from("content_tag_runs")
    .select("collection_id, status, to_tag, tagged, error, created_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(100);
  const lastTagRun = new Map<
    string,
    { status: string; to_tag: number; tagged: number; error: string | null }
  >();
  for (const t of tagRuns ?? [])
    if (!lastTagRun.has(t.collection_id)) lastTagRun.set(t.collection_id, t);
  if ([orgError, collectionsError, spendError, tagRunsError].some(Boolean))
    throw new Error("Could not load this workspace view");
  if (!org) notFound();
  const budgetLeft = Math.max(
    0,
    collectMonthlyCapUsd() -
      (spend ?? []).reduce((s, r) => s + Number(r.cost_usd), 0),
  );
  const working =
    (collections ?? []).some(
      (c) => c.status === "pending" || c.status === "running",
    ) ||
    [...lastTagRun.values()].some(
      (t) => t.status === "pending" || t.status === "running",
    );

  // Videos this brand's collections found (inner join; RLS also enforces visibility).
  let vq = supabase
    .from("content_videos")
    .select(
      "id, url, caption, author_handle, cover_url, author_followers, views, saves, engagement_rate, posted_at, duration_s, has_shop_product, is_ad, transcript, content_video_tags(hook_type, format), content_collection_items!inner(org_id, collection_id)",
    )
    .eq("content_collection_items.org_id", orgId);
  if (selected) vq = vq.eq("content_collection_items.collection_id", selected);
  const { data: rawVideos, error: videosError } = await vq
    .not(SORTS[sortKey].col, "is", null)
    .order(SORTS[sortKey].col, { ascending: false })
    .limit(150);
  if (videosError) throw new Error("Could not load your library");
  const seen = new Set<string>();
  const videos = ((rawVideos ?? []) as unknown as Video[]).filter((v) =>
    seen.has(v.id) ? false : (seen.add(v.id), true),
  );

  const q = (extra: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const merged = {
      c: selected,
      sort: sortKey,
      dim,
      expert: expertOnly ? "1" : null,
      ...extra,
    };
    for (const [k, v] of Object.entries(merged)) if (v) u.set(k, v);
    return `?${u.toString()}`;
  };

  return (
    <>
      <AutoRefresh active={working} />
      <BrandTabs orgId={orgId} orgName={org.name} active="library" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">
        Content library
      </h1>
      <p className="page-summary">
        {videos.length > 0 ? (
          <><strong>{videos.length}{videos.length >= 150 ? "+" : ""} public videos</strong> {selected ? "in this collection" : `from ${(collections ?? []).length} collection${(collections ?? []).length === 1 ? "" : "s"}`} · searches stay private to your brand</>
        ) : "Public TikTok videos you collect, with their captions, creators and scripts. Searches stay private."}
      </p>

      {org.is_demo ? (
        <div className="mt-6 rounded-xl border border-current/15 p-5 text-sm">
          <p className="font-medium">The demo brand doesn&apos;t collect public videos.</p>
          <p className="mt-1 opacity-75">
            In your own brand, type a hashtag or keyword here (e.g. #barriercream) and Meravo collects the public TikTok videos for it:
            views, captions, creators and what&apos;s said in each video. The AI labels each one (hook, format, demo), and those labels feed
            your weekly briefs, Creative teardown and the &ldquo;Will this sell?&rdquo; score. The cost shows before you collect.
          </p>
        </div>
      ) : (
        <details
          className="mt-6 rounded-xl border border-current/15 p-5"
          open={(collections ?? []).length === 0}
        >
          <summary className="cursor-pointer font-medium">
            + New collection
          </summary>
          <CollectionForm orgId={orgId} budgetLeft={budgetLeft} />
        </details>
      )}

      {(collections ?? []).length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-medium opacity-60">
            Your collections
          </h2>
          <ul className="mt-2 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            <li>
              <Link
                href={q({ c: null })}
                className={`block px-4 py-2 ${!selected ? "font-semibold" : "opacity-70"}`}
              >
                All collections
              </Link>
            </li>
            {(collections ?? []).map((c) => (
              <li key={c.id}>
                <Link
                  href={q({ c: c.id })}
                  className={`flex flex-wrap justify-between gap-2 px-4 py-2 hover:bg-current/5 ${selected === c.id ? "font-semibold" : ""}`}
                >
                  <span>
                    {c.name}
                    {c.depth === "deep" ? " · deep" : ""}
                  </span>
                  <span
                    className={
                      c.status === "failed" || c.status === "blocked"
                        ? "text-red-600"
                        : "opacity-70"
                    }
                  >
                    {c.status === "completed"
                      ? `${c.found_count} videos (${c.new_count} new) · $${Number(c.cost_usd ?? 0).toFixed(2)}`
                      : STATUS[c.status]}
                    {c.error ? ` · ${c.error}` : ""}
                  </span>
                </Link>
                {c.status === "completed" &&
                  (() => {
                    const t = lastTagRun.get(c.id);
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 text-xs opacity-70">
                        <span>
                          {!t
                            ? "Not labelled yet"
                            : t.status === "completed"
                              ? `Labelled ${t.tagged} of ${t.to_tag} new videos`
                              : t.status === "running" || t.status === "pending"
                                ? `Labelling… ${t.tagged}/${t.to_tag}`
                                : `Labelling ${t.status}${t.error ? `: ${t.error}` : ""}`}
                        </span>
                        {(!t ||
                          t.status === "failed" ||
                          t.status === "blocked" ||
                          t.status === "completed") && (
                          <ActionForm
                            action={startTagging.bind(null, orgId, c.id)}
                          >
                            <button className="underline">
                              {t?.status === "completed"
                                ? "Label any new videos"
                                : "Label videos"}
                            </button>
                          </ActionForm>
                        )}
                      </div>
                    );
                  })()}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(collections ?? []).length > 0 && (
        <WhatWorks
          orgId={orgId}
          collectionId={selected}
          dim={dim}
          expertOnly={expertOnly}
          hrefFor={(d) => q({ dim: d })}
          expertHref={q({ expert: expertOnly ? null : "1" })}
        />
      )}

      {(videos ?? []).length > 0 && (
        <section className="mt-8">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="opacity-60">Sort by:</span>
            {Object.entries(SORTS).map(([k, v]) => (
              <Link
                key={k}
                href={q({ sort: k })}
                className={
                  k === sortKey
                    ? "font-semibold underline"
                    : "opacity-70 hover:opacity-100"
                }
              >
                {v.label}
              </Link>
            ))}
          </div>
          <div className="mt-3 overflow-x-auto rounded-xl border border-current/15">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left opacity-60">
                <tr>
                  <th className="px-3 py-2 font-medium">Video</th>
                  <th className="px-3 py-2 font-medium">Creator</th>
                  <th className="px-3 py-2 text-right font-medium">Views</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Eng. rate
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Saves</th>
                  <th className="px-3 py-2 text-right font-medium">Length</th>
                  <th className="px-3 py-2 font-medium">Posted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {videos.map((v) => (
                  <tr key={v.id} className="align-top hover:bg-current/5">
                    <td className="max-w-sm px-3 py-2">
                      <span className="flex gap-3">
                      <VideoThumb cover={v.cover_url} handle={v.author_handle} size="sm" />
                      <span className="min-w-0">
                      <Link
                        href={`/app/${orgId}/library/${v.id}`}
                        className="line-clamp-2 underline-offset-2 hover:underline"
                      >
                        {v.caption || "(no caption)"}
                      </Link>
                      <span className="mt-1 block text-xs opacity-60">
                        {v.content_video_tags
                          ? `${label("hook_type", v.content_video_tags.hook_type)} hook · ${label("format", v.content_video_tags.format)} · `
                          : ""}
                        {v.has_shop_product ? "Shop product · " : ""}
                        {v.is_ad ? "Ad · " : ""}
                        {v.transcript ? "Has script" : "No script"}
                      </span>
                      </span>
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      @{v.author_handle ?? "?"}
                      <span className="block text-xs opacity-60">
                        {compact(v.author_followers)} followers
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{compact(v.views)}</td>
                    <td className="px-3 py-2 text-right">
                      {pct(v.engagement_rate)}
                    </td>
                    <td className="px-3 py-2 text-right">{compact(v.saves)}</td>
                    <td className="px-3 py-2 text-right">
                      {v.duration_s
                        ? `${Math.round(Number(v.duration_s))}s`
                        : "–"}
                    </td>
                    <td className="px-3 py-2">
                      {v.posted_at
                        ? new Date(v.posted_at).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "2-digit",
                          })
                        : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs opacity-60">
            Engagement rate = (likes + comments + shares + saves) ÷ views.
            Showing the top 150.
          </p>
        </section>
      )}
    </>
  );
}

export default function LibraryPage(props: PageProps<"/app/[orgId]/library">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading library…</p>}>
        <Library params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
