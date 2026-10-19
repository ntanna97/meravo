import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { label, TAXONOMY } from "@/lib/content/tags";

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

async function VideoDetail({ params }: { params: Promise<{ orgId: string; videoId: string }> }) {
  const { orgId, videoId } = await params;
  const supabase = await createClient();
  const [{ data: v }, { data: t }] = await Promise.all([
    supabase.from("content_videos").select("*").eq("id", videoId).maybeSingle(),
    supabase.from("content_video_tags").select("*").eq("video_id", videoId).maybeSingle(),
  ]);
  if (!v) notFound(); // RLS: only videos this person's brands collected
  const comments = (v.top_comments ?? []) as { text: string; likes: number }[];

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

      <div className="mt-6 flex flex-wrap gap-2 text-xs">
        {v.has_shop_product && <span className="rounded-full border border-current/20 px-2 py-1">🛍 Has TikTok Shop product</span>}
        {v.is_ad && <span className="rounded-full border border-current/20 px-2 py-1">Ad</span>}
        {v.is_sponsored && <span className="rounded-full border border-current/20 px-2 py-1">Sponsored</span>}
        {v.is_slideshow && <span className="rounded-full border border-current/20 px-2 py-1">Slideshow</span>}
        {v.music_name && <span className="rounded-full border border-current/20 px-2 py-1">♪ {v.music_name}{v.music_original ? " (original)" : ""}</span>}
        {(v.hashtags ?? []).map((h: string) => <span key={h} className="rounded-full border border-current/20 px-2 py-1">#{h}</span>)}
      </div>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">AI labels</h2>
        {!t ? (
          <p className="mt-2 text-sm opacity-60">Not labelled yet.</p>
        ) : (
          <div className="mt-2 rounded-xl border border-current/15 p-4 text-sm">
            <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {(["hook_type", "format", "demo_style", "cta", "creator_type", "tone"] as const).map((d) => (
                <div key={d} className="flex justify-between gap-3">
                  <dt className="opacity-60">{{ hook_type: "Hook", format: "Format", demo_style: "Demo", cta: "Call to action", creator_type: "Creator", tone: "Tone" }[d]}</dt>
                  <dd className="text-right font-medium">{label(d, t[d])}</dd>
                </div>
              ))}
            </dl>
            {t.hook_text && <p className="mt-3"><span className="opacity-60">Opening line:</span> &ldquo;{t.hook_text}&rdquo;</p>}
            {(t.claims ?? []).length > 0 && (
              <p className="mt-2"><span className="opacity-60">Claims:</span> {(t.claims as string[]).map((c) => `“${c}”`).join(", ")}
                {(t.claim_types ?? []).length > 0 && <span className="opacity-60"> ({(t.claim_types as string[]).map((c) => (TAXONOMY.claim_types as Record<string, string>)[c] ?? c).join(", ")})</span>}
              </p>
            )}
            {t.audience && <p className="mt-2"><span className="opacity-60">Audience:</span> {t.audience}</p>}
            {(t.skin_concerns ?? []).length > 0 && <p className="mt-2"><span className="opacity-60">Skin concerns:</span> {(t.skin_concerns as string[]).join(", ")}</p>}
            <p className="mt-2 opacity-60">
              {t.mentions_price ? "Mentions price · " : ""}{t.has_discount ? "Mentions a discount · " : ""}
              Confidence {Math.round(Number(t.confidence ?? 0) * 100)}% · based on text only · {t.model}
            </p>
            {t.evidence && <p className="mt-1 text-xs opacity-50">Why: {t.evidence}</p>}
          </div>
        )}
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
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <Suspense fallback={<p className="opacity-70">Loading…</p>}>
        <VideoDetail params={props.params} />
      </Suspense>
    </main>
  );
}
