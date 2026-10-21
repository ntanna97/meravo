import type { WorkerTx } from "../db/worker";
import type { LabelledVideo } from "./patterns";

/** Kitchen: every video credited with units in the last `days` days, with its views and shared labels. */
export async function loadLabelledVideos(tx: WorkerTx, days = 90): Promise<LabelledVideo[]> {
  const rows = await tx`
    select v.id::text as video_id, c.units::float8 as units, v.views::float8 as views, v.duration_s::float8 as duration_s,
           v.author_followers::float8 as author_followers, t.video_id is not null as has_tags, t.hook_type, t.format, t.demo_style,
           t.cta, t.creator_type, t.tone, coalesce(t.claim_types, '{}') as claim_types, t.has_discount
    from (select video_id, sum(est_units) as units from public.market_video_credits
          where jump_date >= current_date - ${days}::int group by video_id) c
    join public.content_videos v on v.id = c.video_id
    left join public.content_video_tags t on t.video_id = v.id`;
  return rows.map((r) => ({
    video_id: r.video_id as string, units: Number(r.units), views: r.views === null ? null : Number(r.views),
    duration_s: r.duration_s === null ? null : Number(r.duration_s), author_followers: r.author_followers === null ? null : Number(r.author_followers),
    tags: r.has_tags ? { hook_type: r.hook_type, format: r.format, demo_style: r.demo_style, cta: r.cta, creator_type: r.creator_type, tone: r.tone, claim_types: r.claim_types as string[], has_discount: r.has_discount } : null,
  }));
}
