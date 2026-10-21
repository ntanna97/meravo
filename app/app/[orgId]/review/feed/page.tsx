import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BrandTabs } from "@/components/brand-tabs";
import { buildQueue } from "@/lib/review/ratings";
import { ReviewTabs } from "../review-tabs";
import { loadRatingData } from "../rating-data";
import { RatingFeed } from "./rating-feed";

export const metadata = { title: "Rating feed · Meravo" };

async function Feed({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name, is_demo").eq("id", orgId).maybeSingle();
  if (!org) notFound();
  const data = await loadRatingData(supabase, orgId);
  const { data: mine } = data.me
    ? await supabase.from("memberships").select("role").eq("org_id", orgId).eq("user_id", data.me).maybeSingle()
    : { data: null };
  const canRate = mine?.role === "owner" || data.reviewers.some((r) => r.user_id === data.me && r.active);
  // A fresh order each visit (per person, per minute) so two experts don't see the same sequence.
  const seed = [...(data.me ?? "")].reduce((a, c) => a + c.charCodeAt(0), 0) + Math.floor(Date.parse(new Date().toISOString()) / 60000);
  const cards = canRate && !org.is_demo ? buildQueue([...data.videos.keys()], data.ratings, data.me ?? "", seed) : [];
  const meta = Object.fromEntries([...data.videos.values()].map((v) => [v.tiktok_id, { caption: v.caption, creator: v.creator }]));

  return (
    <>
      <BrandTabs orgId={orgId} orgName={org.name} active="review" />
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">Expert review</h1>
      <ReviewTabs orgId={orgId} active="feed" />
      <p className="mt-4 max-w-2xl text-sm opacity-70">
        Watch your brand&apos;s TikTok videos one at a time and rate them in a few seconds. Several experts can rate the same video;
        Meravo combines their answers and learns whose calls match real sales. Videos play from TikTok and are never downloaded.
      </p>
      {org.is_demo ? (
        <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm">
          The demo brand&apos;s videos are made up, so they can&apos;t play here. See <Link href={`/app/${orgId}/review/scores`} className="underline">Expert scores</Link> for how results look.
        </p>
      ) : !canRate ? (
        <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm">
          Only the brand&apos;s owners and named reviewers can rate. An owner can add reviewers on the <Link href={`/app/${orgId}/review`} className="underline">Label check</Link> tab.
        </p>
      ) : data.videos.size === 0 ? (
        <p className="mt-6 rounded-xl border border-current/15 p-5 text-sm">
          No videos yet. Collect public videos in the <Link href={`/app/${orgId}/library`} className="underline">Content library</Link>, or upload your TikTok Shop video export in <Link href={`/app/${orgId}/briefs`} className="underline">Weekly briefs</Link>.
        </p>
      ) : (
        <RatingFeed orgId={orgId} cards={cards} meta={meta} />
      )}
    </>
  );
}

export default function FeedPage(props: PageProps<"/app/[orgId]/review/feed">) {
  return (
    <main id="workspace-content" tabIndex={-1} className="workspace-page">
      <Suspense fallback={<p className="opacity-70">Loading the feed…</p>}>
        <Feed params={props.params} />
      </Suspense>
    </main>
  );
}
