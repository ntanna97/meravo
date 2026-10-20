import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import type { ClaimIn } from "../../lib/content/hypotheses";
import { TAXONOMY } from "../../lib/content/tags";
import { buildOutreachPrompt, guardOutreach, OUTREACH_SYSTEM, OUTREACH_VERSION, OutreachSchema, type VideoIn } from "../../lib/creators/outreach";
import { STAGES, type Stage } from "../../lib/creators/match";

type Payload = { draftId: string; orgId: string };
const label = (dim: keyof typeof TAXONOMY, v: string | null) => (v ? ((TAXONOMY[dim] as Record<string, string>)[v] ?? v) : null);

// Writes one personal invitation for a creator in a campaign, from that creator's real videos and the
// campaign's approved terms, then runs the code guard. Never sends anything.
export const draftOutreach = task({
  id: "draft-outreach",
  maxDuration: 120,
  concurrency: { perKey: 2 },
  retry: { maxAttempts: 1 },
  run: async ({ draftId, orgId }: Payload, { ctx }) => {
    const input = await withOrg(orgId, async (tx) => {
      const [d] = await tx`select id, status, campaign_id, creator_id from public.outreach_drafts where id = ${draftId} for update`;
      if (!d || d.status !== "pending") return null;
      await tx`update public.outreach_drafts set status = 'running', run_id = ${ctx.run.id}, version = ${OUTREACH_VERSION} where id = ${draftId}`;
      const [camp] = await tx`
        select c.product_id, c.objective, c.commission_pct::float8 as commission_pct, c.max_commission_pct::float8 as max_commission_pct,
               c.flat_fee_usd::float8 as flat_fee_usd, c.max_flat_fee_usd::float8 as max_flat_fee_usd,
               h.title, h.example_hook_line, h.creative_outline
        from public.affiliate_campaigns c left join public.creative_hypotheses h on h.id = c.hypothesis_id
        where c.id = ${d.campaign_id}`;
      const [product] = await tx`select name, category from public.products where id = ${camp.product_id}`;
      const claims = (await tx`select id, claim_text, status, source_type, true as has_source from public.product_claims where product_id = ${camp.product_id}`) as unknown as ClaimIn[];
      const [brand] = await tx`select tone_of_voice, positioning, banned_phrases from public.brand_profiles limit 1`;
      const [org] = await tx`select name from public.organizations where id = ${orgId}`;
      const [creator] = await tx`select handle, display_name, bio from public.brand_creators where id = ${d.creator_id}`;
      const [rel] = await tx`select preferences from public.creator_relationships where creator_id = ${d.creator_id}`;
      const events = await tx`
        select e.stage, e.created_at, p.name from public.creator_pipeline_events e join public.products p on p.id = e.product_id
        where e.creator_id = ${d.creator_id} order by e.seq desc limit 10`;
      const videos = await tx`
        select v.id, v.caption, v.transcript, v.views, v.posted_at, e.format, e.hook_type, e.demo_style
        from public.content_videos v
        left join public.effective_tags(${orgId}::uuid, null) e on e.video_id = v.id
        where lower(v.author_handle) = lower(${creator.handle}) and coalesce(v.is_slideshow, false) = false
        order by v.posted_at desc nulls last limit 8`;
      return { d, camp, product, claims, brand, org, creator, rel, events, videos };
    });
    if (!input) return { skipped: "already handled" };

    try {
      const { camp, claims, brand, creator } = input;
      const verified = claims.filter((c) => c.status === "verified");
      const vids: (VideoIn & { id: string })[] = input.videos.map((v) => ({
        id: v.id as string,
        caption: v.caption, transcript: v.transcript ? String(v.transcript).slice(0, 800) : null,
        views: v.views === null ? null : Number(v.views), posted_at: v.posted_at ? new Date(v.posted_at).toISOString() : null,
        labels: [label("format", v.format), label("hook_type", v.hook_type), label("demo_style", v.demo_style)].filter(Boolean).join(" · ") || null,
      }));
      const ai = await callStructured({
        orgId, feature: "creator_outreach", model: "claude-sonnet-5-5", system: OUTREACH_SYSTEM,
        user: buildOutreachPrompt({
          brand: { name: input.org.name, tone: brand?.tone_of_voice ?? null, positioning: brand?.positioning ?? null },
          product: { name: input.product.name, category: input.product.category },
          claims: verified.map((c) => c.claim_text),
          idea: camp.title ? { title: camp.title, hook: camp.example_hook_line, outline: camp.creative_outline } : null,
          offer: { commission_pct: camp.commission_pct, flat_fee_usd: camp.flat_fee_usd, deliverable: null },
          creator: { handle: creator.handle, name: creator.display_name, bio: creator.bio },
          videos: vids, preferences: input.rel?.preferences ?? null,
          history: input.events.map((e) => `${new Date(e.created_at).toISOString().slice(0, 10)}: ${STAGES[e.stage as Stage] ?? e.stage} (${e.name})`),
        }),
        schema: OutreachSchema, toolName: "write_invitation", toolDescription: "Write the personal invitation for this creator.",
        maxTokens: 1200, runId: ctx.run.id,
      });
      const g = guardOutreach(ai.data.message, {
        terms: { commission_pct: camp.commission_pct, max_commission_pct: camp.max_commission_pct, flat_fee_usd: camp.flat_fee_usd, max_flat_fee_usd: camp.max_flat_fee_usd },
        claims, banned: brand?.banned_phrases ?? [], refs: ai.data.personal_refs, videos: vids,
      });
      const used = ai.data.personal_refs.map((r) => ({ n: r.video, video_id: vids[r.video - 1]?.id ?? null, caption: vids[r.video - 1]?.caption?.slice(0, 200) ?? null, detail: r.detail }));
      await withOrg(orgId, (tx) => tx`
        update public.outreach_drafts set status = 'completed', message = ${ai.data.message.slice(0, 2000)},
          personal_refs = ${tx.json(ai.data.personal_refs as never)}, fit_reason = ${ai.data.fit_reason.slice(0, 500)},
          brief_points = ${tx.json(ai.data.brief_points as never)}, videos_used = ${tx.json(used as never)},
          guard_status = ${g.status}, guard_findings = ${tx.json(g.findings as never)}, model = ${ai.model}, cost_usd = ${ai.costUsd}, completed_at = now()
        where id = ${draftId}`);
      logger.log("Invitation drafted", { guard: g.status, refs: used.length, cost: ai.costUsd });
      return { guard: g.status };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.outreach_drafts set status = ${blocked ? "blocked" : "failed"}, error = ${message}, completed_at = now() where id = ${draftId}`).catch(() => undefined);
      if (blocked) return { blocked: message };
      throw err;
    }
  },
});
