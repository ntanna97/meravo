import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { median, scoreCreators, type Candidate, type History } from "../../lib/creators/match";

type Payload = { shortlistId: string; orgId: string };

// Scores the creators behind this brand's library videos against one approved idea.
// Runs as the one-brand kitchen key. No AI, no spend, no contact with anyone.
export const matchCreators = task({
  id: "match-creators",
  maxDuration: 120,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 2 },
  run: async ({ shortlistId, orgId }: Payload, { ctx }) => {
    try {
      return await withOrg(orgId, async (tx) => {
        const [sl] = await tx`
          select id, product_id, hypothesis_id, status from public.creator_shortlists where id = ${shortlistId} for update`;
        if (!sl) throw new Error("Shortlist not found for this brand");
        if (sl.status === "completed") return { alreadyDone: true };
        await tx`update public.creator_shortlists set status = 'running', run_id = ${ctx.run.id}, error = null where id = ${shortlistId}`;

        const [idea] = await tx`select hook_type, format, demo_style from public.creative_hypotheses where id = ${sl.hypothesis_id}`;
        const [product] = await tx`select category from public.products where id = ${sl.product_id}`;
        if (!idea) throw new Error("The idea for this shortlist is missing.");

        // Every labelled, usable video this brand's collections found, with its creator.
        const vids = await tx`
          select e.video_id as id, e.engagement_rate::float8 as engagement_rate, e.views, v.caption,
                 e.hook_type, e.format, e.demo_style, e.creator_type, t.product_category,
                 lower(v.author_handle) as handle, v.author_name, v.author_followers, v.author_verified,
                 v.author_is_seller, v.author_bio
        from public.effective_tags(${orgId}::uuid, null) e
        join public.content_videos v on v.id = e.video_id
        left join public.content_video_tags t on t.video_id = e.video_id
        where v.author_handle is not null and e.review_decision is distinct from 'unusable'`;

        const byHandle = new Map<string, Candidate>();
        for (const r of vids) {
          const c: Candidate = byHandle.get(r.handle) ?? {
            handle: r.handle, name: r.author_name, followers: r.author_followers === null ? null : Number(r.author_followers),
            verified: r.author_verified, is_seller: r.author_is_seller, bio: r.author_bio, videos: [],
          };
          c.videos.push({
            id: r.id, engagement_rate: r.engagement_rate, views: r.views === null ? null : Number(r.views), caption: r.caption,
            hook_type: r.hook_type, format: r.format, demo_style: r.demo_style, creator_type: r.creator_type, product_category: r.product_category,
          });
          byHandle.set(r.handle, c);
        }
        // What the brand already knows: sales by creator (TikTok Shop export), past relationship, do-not-contact.
        const sold = await tx`
          select lower(creator) as handle, sum(views)::float8 as views, sum(gmv_usd)::float8 as gmv
          from public.shop_videos_latest(${orgId}::uuid, null) where creator is not null group by 1`;
        const sales = new Map(sold.map((r) => [String(r.handle).replace(/^@/, ""), { views: Number(r.views), gmv: Number(r.gmv) }]));
        const per1k = sold.filter((r) => Number(r.views) > 0).map((r) => (Number(r.gmv) / Number(r.views)) * 1000);
        const past = await tx`
          select lower(bc.handle) as handle, array_agg(distinct e.stage) as stages
          from public.creator_pipeline_events e join public.brand_creators bc on bc.id = e.creator_id group by 1`;
        const history = new Map<string, History>();
        for (const r of past) {
          const st = new Set(r.stages as string[]);
          history.set(r.handle, st.has("posted") || st.has("measured") ? "posted"
            : st.has("accepted") || st.has("sample_sent") || st.has("sample_delivered") ? "accepted"
            : st.has("replied") ? "replied" : st.has("declined") ? "declined" : st.has("invited") ? "contacted" : "none");
        }
        const dnc = await tx`
          select lower(bc.handle) as handle from public.creator_relationships r
          join public.brand_creators bc on bc.id = r.creator_id where r.status = 'do_not_contact'`;
        const excluded = new Set(dnc.map((r) => r.handle as string));

        const libraryMedian = median(vids.map((r) => r.engagement_rate).filter((x): x is number => x !== null));
        const matches = scoreCreators(
          [...byHandle.values()],
          { hook_type: idea.hook_type, format: idea.format, demo_style: idea.demo_style },
          product?.category ?? null,
          libraryMedian,
          25,
          { sales, salesMedianPer1k: median(per1k), history, excluded },
        );

        let rank = 0;
        for (const m of matches) {
          const c = byHandle.get(m.handle)!;
          const [row] = await tx`
            insert into public.brand_creators (org_id, handle, display_name, followers, verified, is_seller, bio)
            values (${orgId}, ${c.handle}, ${c.name}, ${c.followers}, ${c.verified}, ${c.is_seller}, ${c.bio ? c.bio.slice(0, 500) : null})
            on conflict (org_id, platform, handle) do update
              set display_name = excluded.display_name, followers = excluded.followers, verified = excluded.verified,
                  is_seller = excluded.is_seller, bio = excluded.bio, refreshed_at = now()
            returning id`;
          await tx`
            insert into public.creator_matches (org_id, shortlist_id, creator_id, rank, score, tier, reasons, evidence_video_ids, median_er, videos, breakdown)
            values (${orgId}, ${shortlistId}, ${row.id}, ${++rank}, ${m.score}, ${m.tier}, ${tx.json(m.reasons as never)},
                    ${m.evidence_video_ids}::uuid[], ${m.median_er}, ${m.videos}, ${tx.json(m.breakdown as never)})`;
        }
        await tx`
          update public.creator_shortlists
          set status = 'completed', candidates = ${byHandle.size}, matched = ${matches.length}, completed_at = now()
          where id = ${shortlistId}`;
        logger.log("Creators matched", { candidates: byHandle.size, matched: matches.length });
        return { candidates: byHandle.size, matched: matches.length };
      });
    } catch (err) {
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.creator_shortlists set status = 'failed', error = ${message}, completed_at = now()
        where id = ${shortlistId} and status <> 'completed'`).catch(() => undefined);
      throw err;
    }
  },
});
