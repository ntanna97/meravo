import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import { buildTagPrompt, matchTags, TAG_SYSTEM, TAG_VERSION, TagBatchSchema } from "../../lib/content/tags";

type Payload = { tagRunId: string; orgId: string };
const BATCH = 10;
const MODEL = "claude-haiku-5-5" as const;

// Labels the videos in one collection that don't have current labels yet.
// Labels are shared (public content), so a video is labelled once, ever, at the requesting brand's cost.
export const tagVideos = task({
  id: "tag-videos",
  maxDuration: 1800,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ tagRunId, orgId }: Payload, { ctx }) => {
    const claimed = await withOrg(orgId, async (tx) => {
      const [r] = await tx`select id, collection_id, status from public.content_tag_runs where id = ${tagRunId} for update`;
      if (!r) throw new Error("Tag run not found for this brand");
      if (r.status !== "pending") return null;
      const videos = await tx`
        select v.id, v.caption, v.hashtags, v.transcript, v.top_comments, v.duration_s, v.has_shop_product, v.author_bio
        from public.content_collection_items i
        join public.content_videos v on v.id = i.video_id
        left join public.content_video_tags t on t.video_id = v.id
        where i.collection_id = ${r.collection_id}
          and (t.video_id is null or t.tag_version < ${TAG_VERSION})
        order by i.rank`;
      await tx`update public.content_tag_runs set status = 'running', run_id = ${ctx.run.id}, to_tag = ${videos.length}
               where id = ${tagRunId}`;
      return videos;
    });
    if (!claimed) return { skipped: "already handled" };

    let tagged = 0;
    let cost = 0;
    try {
      for (let i = 0; i < claimed.length; i += BATCH) {
        const batch = claimed.slice(i, i + BATCH) as unknown as (Parameters<typeof buildTagPrompt>[0][number] & { id: string })[];
        const ai = await callStructured({
          orgId,
          feature: "content_tagging",
          model: MODEL,
          system: TAG_SYSTEM,
          user: buildTagPrompt(batch),
          schema: TagBatchSchema,
          toolName: "label_videos",
          toolDescription: "Return one label object per video, matched by ref.",
          maxTokens: 6000,
          runId: ctx.run.id,
        });
        cost += ai.costUsd;
        const matched = matchTags(batch, ai.data.videos);
        await withOrg(orgId, async (tx) => {
          for (const { video, tag } of matched) {
            await tx`
              insert into public.content_video_tags (
                video_id, hook_type, hook_text, format, demo_style, claims, claim_types, cta, cta_text, creator_type,
                tone, product_category, skin_concerns, audience, mentions_price, has_discount, confidence, evidence,
                basis, model, tag_version, tagged_at)
              values (
                ${video.id}, ${tag.hook_type}, ${tag.hook_text}, ${tag.format}, ${tag.demo_style}, ${tag.claims},
                ${tag.claim_types}, ${tag.cta}, ${tag.cta_text ?? null}, ${tag.creator_type}, ${tag.tone},
                ${tag.product_category ?? null}, ${tag.skin_concerns.map((s) => s.toLowerCase())}, ${tag.audience ?? null},
                ${tag.mentions_price}, ${tag.has_discount}, ${Math.round(tag.confidence * 100) / 100}, ${tag.evidence},
                'text', ${ai.model}, ${TAG_VERSION}, now())
              on conflict (video_id) do update set
                hook_type = excluded.hook_type, hook_text = excluded.hook_text, format = excluded.format,
                demo_style = excluded.demo_style, claims = excluded.claims, claim_types = excluded.claim_types,
                cta = excluded.cta, cta_text = excluded.cta_text, creator_type = excluded.creator_type,
                tone = excluded.tone, product_category = excluded.product_category,
                skin_concerns = excluded.skin_concerns, audience = excluded.audience,
                mentions_price = excluded.mentions_price, has_discount = excluded.has_discount,
                confidence = excluded.confidence, evidence = excluded.evidence, model = excluded.model,
                tag_version = excluded.tag_version, tagged_at = now()`;
          }
          tagged += matched.length;
          await tx`update public.content_tag_runs set tagged = ${tagged}, cost_usd = ${cost} where id = ${tagRunId}`;
        });
      }
      await withOrg(orgId, (tx) => tx`
        update public.content_tag_runs set status = 'completed', completed_at = now() where id = ${tagRunId}`);
      logger.log("Tagging done", { tagged, of: claimed.length, cost });
      return { tagged, of: claimed.length, costUsd: cost };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      await withOrg(orgId, (tx) => tx`
        update public.content_tag_runs
        set status = ${blocked ? "blocked" : "failed"}, error = ${(err instanceof Error ? err.message : "Unknown error").slice(0, 500)},
            completed_at = now()
        where id = ${tagRunId}`).catch(() => undefined);
      if (blocked) return { blocked: true, tagged };
      throw err;
    }
  },
});
