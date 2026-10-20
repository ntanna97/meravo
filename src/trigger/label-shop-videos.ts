import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import { buildTagPrompt, matchTags, TAG_SYSTEM, TagBatchSchema } from "../../lib/content/tags";

type Payload = { orgId: string };
const BATCH = 15;
const MAX_PER_RUN = 300; // keeps one run's AI cost small (cheapest model, ~a cent per batch)

// Labels this brand's TikTok Shop videos (hook / format / demo …) so "what sells" can be grouped.
// 1) If the same TikTok video is already labelled in the content library, copy those labels (free).
// 2) Otherwise ask the cheapest Claude model, from the caption only, best-selling videos first.
export const labelShopVideos = task({
  id: "label-shop-videos",
  maxDuration: 900,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ orgId }: Payload, { ctx }) => {
    const todo = await withOrg(orgId, async (tx) => {
      // Free first: copy library labels for videos we already know.
      const copied = await tx`
        insert into public.shop_video_labels (org_id, video_ref, hook_type, hook_text, format, demo_style, cta, creator_type, tone, claim_types, confidence, source, model)
        select ${orgId}::uuid, s.video_ref, t.hook_type, t.hook_text, t.format, t.demo_style, t.cta, t.creator_type, t.tone, t.claim_types, t.confidence, 'library', t.model
        from public.shop_videos_latest(${orgId}::uuid, null) s
        join public.content_videos v on v.external_id = s.tiktok_id
        join public.content_video_tags t on t.video_id = v.id
        where not s.labelled and s.tiktok_id is not null
        on conflict (org_id, video_ref) do nothing
        returning video_ref`;
      const rows = await tx`
        select video_ref, caption from public.shop_videos_latest(${orgId}::uuid, null)
        where not labelled and caption is not null and length(caption) > 3
        order by gmv_usd desc, views desc
        limit ${MAX_PER_RUN}`;
      return { copied: copied.length, rows: rows as unknown as { video_ref: string; caption: string }[] };
    });

    let labelled = 0;
    let cost = 0;
    try {
      for (let i = 0; i < todo.rows.length; i += BATCH) {
        const batch = todo.rows.slice(i, i + BATCH).map((r) => ({
          id: r.video_ref, caption: r.caption, hashtags: [], transcript: null, top_comments: [], duration_s: null, has_shop_product: true, author_bio: null,
        }));
        const ai = await callStructured({
          orgId, feature: "shop_video_labels", model: "claude-haiku-5-5", system: TAG_SYSTEM, user: buildTagPrompt(batch),
          schema: TagBatchSchema, toolName: "label_videos", toolDescription: "Return one label object per video, matched by ref.",
          maxTokens: 6000, runId: ctx.run.id,
        });
        cost += ai.costUsd;
        const matched = matchTags(batch, ai.data.videos);
        await withOrg(orgId, async (tx) => {
          for (const { video, tag } of matched) {
            await tx`
              insert into public.shop_video_labels (org_id, video_ref, hook_type, hook_text, format, demo_style, cta, creator_type, tone, claim_types, confidence, source, model)
              values (${orgId}, ${video.id}, ${tag.hook_type}, ${tag.hook_text}, ${tag.format}, ${tag.demo_style}, ${tag.cta}, ${tag.creator_type},
                      ${tag.tone}, ${tag.claim_types}, ${Math.round(tag.confidence * 100) / 100}, 'ai', ${ai.model})
              on conflict (org_id, video_ref) do update set
                hook_type = excluded.hook_type, hook_text = excluded.hook_text, format = excluded.format, demo_style = excluded.demo_style,
                cta = excluded.cta, creator_type = excluded.creator_type, tone = excluded.tone, claim_types = excluded.claim_types,
                confidence = excluded.confidence, source = excluded.source, model = excluded.model, labelled_at = now()`;
          }
        });
        labelled += matched.length;
      }
      logger.log("Shop videos labelled", { copied: todo.copied, labelled, cost });
      return { copied: todo.copied, labelled, costUsd: cost };
    } catch (err) {
      if (err instanceof AiBudgetError) return { copied: todo.copied, labelled, blocked: err.message };
      throw err;
    }
  },
});
