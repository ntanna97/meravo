import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { label, TAXONOMY } from "@/lib/content/tags";
import { ActionForm } from "@/components/action-form";
import { breakDownPicked } from "../../teardown/actions";
import { ReviewForm, ReviewHistory, aiWas, type Labels, type ReviewRow } from "./review-panel";

export const metadata = { title: "Video · Meravo" };

const n = (v: number | null) => (v === null || v === undefined ? "–" : new Intl.NumberFormat("en-US").format(v));

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-current/10 p-3">
      <dt className="text-xs opacity-60">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}

const pickLabels = (x: Labels): Labels => ({
  hook_type: x.hook_type, format: x.format, demo_style: x.demo_style, cta: x.cta, creator_type: x.creator_type,
  tone: x.tone, claim_types: x.claim_types ?? [], mentions_price: x.mentions_price, has_discount: x.has_discount,
});

async function VideoDetail({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string; videoId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId, videoId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const [{ data: v }, { data: tRaw }, { data: reviewsRaw }, { data: me }, { data: inBrand }] = await Promise.all([
    supabase.from("content_videos").select("*").eq("id", videoId).maybeSingle(),
    supabase.from("content_video_tags").select("*").eq("video_id", videoId).maybeSingle(),
    supabase
      .from("content_tag_reviews")
      .select("id, decision, reviewer_name, credential, rubric_version, changed_fields, note, created_at, hook_type, format, demo_style, cta, creator_type, tone, claim_types, mentions_price, has_discount")
      .eq("org_id", orgId)
      .eq("video_id", videoId)
      .order("seq", { ascending: false })
      .limit(50),
    supabase.from("org_reviewers").select("active").eq("org_id", orgId).eq("user_id", auth.user?.id ?? "").maybeSingle(),
    supabase.from("content_collection_items").select("video_id").eq("org_id", orgId).eq("video_id", videoId).limit(1),
  ]);
  if (!v || !inBrand?.length) notFound(); // RLS + this brand's own collections only
  const t = tRaw;
  const reviews = (reviewsRaw ?? []) as ReviewRow[];
  const latest = reviews[0] ?? null;
  const ai: Labels | null = t ? pickLabels(t as Labels) : null;
  const shown: Labels | null = latest && latest.decision !== "unusable" ? pickLabels(latest) : ai;
  const amReviewer = !!me?.active;
  const comments = (v.top_comments ?? []) as { text: string; likes: number }[];
  const [{ data: org }, { data: td }] = await Promise.all([
    supabase.from("organizations").select("is_demo").eq("id", orgId).maybeSingle(),
    supabase.from("creative_teardowns").select("id, status").eq("org_id", orgId).eq("video_ref", v.external_id).in("status", ["completed", "running"])
      .order("created_at", { ascending: false }).limit(1),
  ]);
  const teardown = td?.[0] ?? null;

  return (
    <>
      <p className="text-sm opacity-60">
        <Link href={`/app/${orgId}/library`} className="underline">← Content library</Link>
      </p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{v.caption || "(no caption)"}</h1>
      <p className="mt-2 text-sm opacity-70">
        @{v.author_handle} {v.author_verified ? "✓" : ""} · {n(v.author_followers)} followers
        {v.author_is_seller ? " · TikTok Shop seller" : ""} ·{" "}
        <a href={v.url} target="_blank" rel="noopener noreferrer nofollow" className="underline">Open on TikTok</a>
      </p>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Views" value={n(v.views)} />
        <Stat label="Likes" value={n(v.likes)} />
        <Stat label="Comments" value={n(v.comments)} />
        <Stat label="Shares" value={n(v.shares)} />
        <Stat label="Saves" value={n(v.saves)} />
        <Stat label="Engagement rate" value={v.engagement_rate === null ? "–" : `${(Number(v.engagement_rate) * 100).toFixed(2)}%`} />
        <Stat label="Length" value={v.duration_s ? `${Math.round(Number(v.duration_s))} seconds` : "–"} />
        <Stat label="Posted" value={v.posted_at ? new Date(v.posted_at).toLocaleDateString("en-US", { dateStyle: "medium" }) : "–"} />
      </dl>

      <div className="mt-6">
        {teardown ? (
          <Link href={`/app/${orgId}/teardown/${teardown.id}`} className="secondary-button">{teardown.status === "running" ? "Breaking down…" : "See the frame-by-frame breakdown →"}</Link>
        ) : !org?.is_demo && !v.is_slideshow && (
          <ActionForm action={breakDownPicked.bind(null, orgId, `/app/${orgId}/library/${videoId}`)} className="flex flex-wrap items-center gap-3">
            <button name="only" value={`v:${videoId}`} className="primary-button">Break this down</button>
            <span className="text-xs opacity-70">Frame by frame, about 10 cents from your AI budget.</span>
          </ActionForm>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-2 text-xs">
        {v.has_shop_product && <span className="rounded-full border border-current/20 px-2 py-1">🛍 Has TikTok Shop product</span>}
        {v.is_ad && <span className="rounded-full border border-current/20 px-2 py-1">Ad</span>}
        {v.is_sponsored && <span className="rounded-full border border-current/20 px-2 py-1">Sponsored</span>}
        {v.is_slideshow && <span className="rounded-full border border-current/20 px-2 py-1">Slideshow</span>}
        {v.music_name && <span className="rounded-full border border-current/20 px-2 py-1">♪ {v.music_name}{v.music_original ? " (original)" : ""}</span>}
        {(v.hashtags ?? []).map((h: string) => <span key={h} className="rounded-full border border-current/20 px-2 py-1">#{h}</span>)}
      </div>

      {sp.saved === "1" && (
        <p className="mt-6 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm">Review saved. Thank you!</p>
      )}

      <section className="mt-8">
        <h2 className="flex flex-wrap items-baseline gap-3 text-lg font-semibold">
          Labels
          {latest ? (
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-700">
              {latest.decision === "unusable" ? "Expert marked not usable" : `Expert-checked by ${latest.reviewer_name ?? "a reviewer"}`}
            </span>
          ) : t ? (
            <span className="rounded-full bg-current/10 px-2 py-0.5 text-xs font-medium opacity-70">AI guess, not checked yet</span>
          ) : null}
        </h2>
        {latest?.decision === "unusable" && (
          <p className="mt-2 text-sm opacity-70">This video is left out of &ldquo;What works&rdquo;. The AI&apos;s original labels are below.</p>
        )}
        {!t || !shown ? (
          <p className="mt-2 text-sm opacity-60">Not labelled yet.</p>
        ) : (
          <div className="mt-2 rounded-xl border border-current/15 p-4 text-sm">
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {(["hook_type", "format", "demo_style", "cta", "creator_type", "tone"] as const).map((d) => (
                <div key={d} className="flex justify-between gap-3">
                  <dt className="opacity-60">{{ hook_type: "Hook", format: "Format", demo_style: "Demo", cta: "Call to action", creator_type: "Creator", tone: "Tone" }[d]}</dt>
                  <dd className="text-right font-medium">
                    {label(d, shown[d])}
                    {latest && aiWas(d, ai, shown) && <span className="block text-xs font-normal opacity-50 line-through">{aiWas(d, ai, shown)}</span>}
                  </dd>
                </div>
              ))}
            </dl>
            {t.hook_text && <p className="mt-3"><span className="opacity-60">Opening line:</span> &ldquo;{t.hook_text}&rdquo;</p>}
            {(t.claims ?? []).length > 0 && (
              <p className="mt-2"><span className="opacity-60">Claims:</span> {(t.claims as string[]).map((c) => `“${c}”`).join(", ")}
                {shown.claim_types.length > 0 && <span className="opacity-60"> ({shown.claim_types.map((c) => (TAXONOMY.claim_types as Record<string, string>)[c] ?? c).join(", ")})</span>}
              </p>
            )}
            {t.audience && <p className="mt-2"><span className="opacity-60">Audience:</span> {t.audience}</p>}
            {(t.skin_concerns ?? []).length > 0 && <p className="mt-2"><span className="opacity-60">Skin concerns:</span> {(t.skin_concerns as string[]).join(", ")}</p>}
            <p className="mt-2 opacity-60">
              {shown.mentions_price ? "Mentions price · " : ""}{shown.has_discount ? "Mentions a discount · " : ""}
              AI confidence {Math.round(Number(t.confidence ?? 0) * 100)}% · AI used text only · {t.model}
            </p>
            {t.evidence && <p className="mt-1 text-xs opacity-50">Why: {t.evidence}</p>}
          </div>
        )}
      </section>

      <section className="mt-8" id="review">
        <h2 className="text-lg font-semibold">Expert review</h2>
        {amReviewer ? (
          <details open={sp.review === "1" || !latest}>
            <summary className="mt-2 cursor-pointer text-sm font-medium">{latest ? "Review again" : "Check these labels"}</summary>
            <ReviewForm orgId={orgId} videoId={videoId} current={shown ?? ai} hasAi={!!t} goNext={sp.review === "1"} />
          </details>
        ) : (
          <p className="mt-2 text-sm opacity-60">
            Only reviewers can check labels. <Link href={`/app/${orgId}/review`} className="underline">See Expert review</Link>.
          </p>
        )}
        <h3 className="mt-6 text-sm font-medium uppercase tracking-[0.15em] opacity-60">History</h3>
        <ReviewHistory reviews={reviews} />
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Spoken script</h2>
        <p className="mt-2 whitespace-pre-wrap rounded-xl border border-current/15 p-4 text-sm leading-relaxed">
          {v.transcript || "No subtitles were available for this video. (Deep mode tries AI transcription.)"}
        </p>
      </section>

      {comments.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Top comments</h2>
          <ul className="mt-2 divide-y divide-current/10 rounded-xl border border-current/15 text-sm">
            {comments.map((c, i) => (
              <li key={i} className="flex justify-between gap-4 px-4 py-2">
                <span>{c.text}</span>
                <span className="shrink-0 opacity-60">♥ {n(c.likes)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {v.author_bio && (
        <section className="mt-8 text-sm">
          <h2 className="text-lg font-semibold">Creator bio</h2>
          <p className="mt-2 opacity-80">{v.author_bio}</p>
        </section>
      )}

      <p className="mt-8 text-xs opacity-50">
        Source: public scrape via Apify · first seen {new Date(v.first_seen_at).toLocaleDateString("en-US")} · stats refreshed{" "}
        {new Date(v.last_refreshed_at).toLocaleDateString("en-US")}
      </p>
    </>
  );
}

export default function VideoPage(props: PageProps<"/app/[orgId]/library/[videoId]">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <VideoDetail params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
