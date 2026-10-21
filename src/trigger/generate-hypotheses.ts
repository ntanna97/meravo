import { logger, task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, callStructured } from "../../lib/ai";
import { PATTERN_DIMENSIONS } from "../../lib/content/tags";
import {
  buildHypothesisPrompt,
  guardHypothesis,
  HYPOTHESIS_SYSTEM,
  HypothesisBatchSchema,
  selectPatterns,
  type ClaimIn,
  type ExampleIn,
  type FeedbackIn,
  type PatternIn,
  type TestResultIn,
} from "../../lib/content/hypotheses";
import { findingsBlock, headlineFindings, type Basis, type Finding } from "../../lib/teardown/compare";
import { expertBlock, raterStats, videoScores, type Rating, type VideoScore } from "../../lib/review/ratings";
import { buildSalesBlock, guardBrief, WEEKLY_BRIEF_SYSTEM, WeeklyBriefBatchSchema, type SalesPattern, type TopSeller } from "../../lib/briefs/briefs";

import { isSkincare, marketBlock, marketPatterns } from "../../lib/market/patterns";
import { brandEvidence, marketEvidence, sellScore, SCORE_DIMS, SCORE_VERSION, styleBlock, type Evidence } from "../../lib/market/score";
import { label } from "../../lib/content/tags";
import { loadLabelledVideos } from "../../lib/market/load";

const SALES_DIMENSIONS = ["hook_type", "format", "demo_style", "cta", "creator_type", "tone"] as const;

type Payload = { hypothesisRunId: string; orgId: string };

// Claude writes 2–4 creative test ideas for one product from the fact sheet, brand memory and
// this brand's "What works" patterns. A code guard then blocks or flags unsafe ideas.
// Runs as the one-brand kitchen key; AI goes through lib/ai (budget + receipt + trace).
export const generateHypotheses = task({
  id: "generate-hypotheses",
  maxDuration: 240,
  concurrency: { perKey: 2 },
  retry: { maxAttempts: 1 },
  run: async ({ hypothesisRunId, orgId }: Payload, { ctx }) => {
    // 1. Claim the job and gather the evidence (one transaction, as this brand only).
    const input = await withOrg(orgId, async (tx) => {
      const [run] = await tx`
        select id, product_id, status, kind from public.hypothesis_runs where id = ${hypothesisRunId} for update`;
      if (!run) throw new Error("Request not found for this brand");
      if (run.status !== "pending") return null;
      await tx`update public.hypothesis_runs set status = 'running', run_id = ${ctx.run.id} where id = ${hypothesisRunId}`;

      const [product] = await tx`
        select name, category, price_cents, currency, size, ingredients, description
        from public.products where id = ${run.product_id}`;
      const claims = await tx`
        select id, claim_text, status, source_type,
               (coalesce(trim(source_url), '') <> '' or coalesce(trim(source_note), '') <> '') as has_source
        from public.product_claims where product_id = ${run.product_id} order by created_at`;
      const [brand] = await tx`
        select positioning, target_audience, tone_of_voice, banned_phrases from public.brand_profiles limit 1`;

      const patterns: PatternIn[] = [];
      for (const dim of Object.keys(PATTERN_DIMENSIONS)) {
        const rows = await tx`select * from public.what_works(${orgId}::uuid, ${dim}, null, false)`;
        for (const r of rows)
          patterns.push({
            dimension: dim, value: r.value, videos: r.videos, expert_checked: r.expert_checked,
            median_er: Number(r.median_er), lift_vs_library: r.lift_vs_library === null ? null : Number(r.lift_vs_library),
          });
      }

      const examples = await tx`
        select e.video_id as id, v.caption, t.hook_text, e.engagement_rate, e.views,
               e.hook_type, e.format, e.demo_style, e.cta, (e.review_decision is not null) as expert_checked
        from public.effective_tags(${orgId}::uuid, null) e
        join public.content_videos v on v.id = e.video_id
        left join public.content_video_tags t on t.video_id = e.video_id
        where e.engagement_rate is not null and e.review_decision is distinct from 'unusable'
          and coalesce(e.views, 0) >= 1000
        order by (e.review_decision is not null) desc, e.engagement_rate desc
        limit 12`;

      const feedback = await tx`
        select distinct on (h.id) coalesce(d.edited_title, h.title) as title,
               coalesce(d.edited_hypothesis, h.hypothesis) as hypothesis, d.decision, d.note
        from public.hypothesis_decisions d
        join public.creative_hypotheses h on h.id = d.hypothesis_id
        where h.product_id = ${run.product_id}
        order by h.id, d.seq desc
        limit 20`;
      const tests = await tx`
        select coalesce(d.edited_title, h.title) as title, e.primary_metric as metric, r.verdict,
               (r.readout ->> 'relativeLift')::float8 as lift, o.decision as next, o.note
        from public.experiments e
        join public.creative_hypotheses h on h.id = e.hypothesis_id
        left join lateral (select * from public.hypothesis_decisions x where x.hypothesis_id = h.id order by x.seq desc limit 1) d on true
        join lateral (select * from public.experiment_readouts x where x.experiment_id = e.id order by x.created_at desc limit 1) r on true
        left join lateral (select * from public.experiment_outcomes x where x.experiment_id = e.id order by x.seq desc limit 1) o on true
        where e.product_id = ${run.product_id}
        order by r.created_at desc
        limit 10`;
      // Weekly briefs: what actually SOLD (sales per 1,000 views) for this product, or brand-wide if it has too little.
      let teardown: Finding[] = [];
      let teardownBasis: Basis = "sales";
      let expert: { top: VideoScore[]; bottom: VideoScore[]; caps: Map<string, string | null> } | null = null;
      let market: string | null = null;
      let sales: { overall: number | null; totalViews: number; totalGmv: number; patterns: SalesPattern[]; topSellers: TopSeller[] } | null = null;
      // "Will this sell?" evidence (Step 49): the brand's own sales by style, plus skincare market patterns for skincare products.
      const skincare = isSkincare(product?.category ?? null, product?.name ?? null);
      const mp = skincare ? marketPatterns(await loadLabelledVideos(tx)) : null;
      const scoreBrand: Evidence[] = [];
      for (const d of SCORE_DIMS) scoreBrand.push(...brandEvidence(d, (await tx`select value, videos, views, lift from public.sales_patterns(${orgId}::uuid, ${d}, null)`) as unknown as { value: string; videos: number; views: number; lift: number | null }[]));
      const scoreMarket = mp ? marketEvidence(mp.patterns) : [];
      const styles = styleBlock(scoreBrand, scoreMarket, (dim, v) => label(dim, v));
      if (run.kind === "weekly_brief") {
        // Skincare products also get the public "what sells in skincare" patterns (Step 46), as weaker evidence.
        if (mp) market = marketBlock(mp);
        const [own] = await tx`select count(*)::int as n from public.shop_videos_latest(${orgId}::uuid, ${run.product_id}::uuid) where views > 0`;
        const scope = own.n >= 10 ? run.product_id : null;
        const [tot] = await tx`
          select coalesce(sum(views), 0)::float8 as views, coalesce(sum(gmv_usd), 0)::float8 as gmv
          from public.shop_videos_latest(${orgId}::uuid, ${scope}::uuid) where views > 0`;
        const sp: SalesPattern[] = [];
        for (const dim of SALES_DIMENSIONS) {
          const rows = await tx`select * from public.sales_patterns(${orgId}::uuid, ${dim}, ${scope}::uuid)`;
          for (const r of rows.slice(0, 5))
            sp.push({ dimension: dim, value: r.value, videos: r.videos, views: Number(r.views), gmv: Number(r.gmv), gmv_per_1k: r.gmv_per_1k === null ? null : Number(r.gmv_per_1k), lift: r.lift === null ? null : Number(r.lift) });
        }
        const top = await tx`select * from public.top_sellers(${orgId}::uuid, ${scope}::uuid, 10)`;
        const [td] = await tx`
          select findings, basis from public.teardown_runs where status = 'completed' and competitor_id is null and jsonb_array_length(findings) > 0
          order by completed_at desc limit 1`;
        teardown = (td?.findings ?? []) as Finding[];
        teardownBasis = (td?.basis ?? "sales") as Basis;
        // Expert rating feed: combined, track-record-weighted "would this sell" scores.
        const rs = (await tx`
          select r.rater_id, r.kind, r.tiktok_id, r.other_tiktok_id, r.would_sell, r.hook, r.flags, r.winner, r.seq::float8 as seq
          from public.content_ratings r order by r.seq limit 20000`) as unknown as Rating[];
        if (rs.length) {
          const per1k = new Map(
            ((await tx`select tiktok_id, views::float8 as views, gmv_usd::float8 as gmv from public.shop_videos_latest(${orgId}::uuid, null) where tiktok_id is not null and views > 0`) as unknown as { tiktok_id: string; views: number; gmv: number }[])
              .map((v) => [v.tiktok_id, (v.gmv / v.views) * 1000]),
          );
          const weights = new Map(raterStats(rs, per1k).map((r) => [r.rater_id, r.weight]));
          const scored = videoScores(rs, weights).filter((v) => v.raters >= 2 && v.weighted !== null);
          const ids = scored.map((v) => v.tiktok_id);
          const caps = new Map(((await tx`
            select tiktok_id as id, caption from public.shop_videos_latest(${orgId}::uuid, null) where tiktok_id = any(${ids})
            union all select external_id, caption from public.content_videos where external_id = any(${ids})`) as unknown as { id: string; caption: string | null }[])
            .map((c) => [c.id, c.caption]));
          if (scored.length >= 4) expert = { top: scored.slice(0, Math.min(5, scored.length - 3)), bottom: scored.slice(-3).reverse(), caps };
        }
        sales = {
          overall: tot.views > 0 ? (tot.gmv / tot.views) * 1000 : null, totalViews: tot.views, totalGmv: tot.gmv, patterns: sp,
          topSellers: top.map((t) => ({ ref: t.video_ref, creator: t.creator, caption: t.caption, views: Number(t.views), gmv: Number(t.gmv_usd), gmv_per_1k: t.gmv_per_1k === null ? null : Number(t.gmv_per_1k), hook_type: t.hook_type, format: t.format, demo_style: t.demo_style })),
        };
      }
      return { product, claims, brand, patterns, examples, feedback, tests, kind: run.kind as string, sales, teardown, teardownBasis, expert, market, styles, scoreBrand, scoreMarket };
    });
    if (!input) return { skipped: "already handled" };

    try {
      // Only verified claims reach the AI (the product page promises this). Unverified ones are counted, not shown.
      const allClaims = input.claims as unknown as ClaimIn[];
      const claims = allClaims.filter((c) => c.status === "verified");
      const unverifiedCount = allClaims.filter((c) => c.status === "unverified").length;
      const banned: string[] = input.brand?.banned_phrases ?? [];
      const patterns = selectPatterns(input.patterns);
      const examples = (input.examples as unknown as ExampleIn[]).map((e) => ({ ...e, engagement_rate: e.engagement_rate === null ? null : Number(e.engagement_rate), views: e.views === null ? null : Number(e.views) }));
      const p = input.product;
      const user = buildHypothesisPrompt({
        product: {
          name: p.name, category: p.category, size: p.size, ingredients: p.ingredients, description: p.description,
          price: p.price_cents === null ? null : `${(p.price_cents / 100).toFixed(2)} ${p.currency}`,
        },
        claims,
        brand: input.brand
          ? {
              positioning: input.brand.positioning, target_audience: input.brand.target_audience,
              tone_of_voice: input.brand.tone_of_voice, banned_phrases: banned,
            }
          : null,
        patterns,
        examples,
        feedback: input.feedback as unknown as FeedbackIn[],
        unverifiedCount,
        tests: input.tests as unknown as TestResultIn[],
      });

      const weekly = input.kind === "weekly_brief" && input.sales !== null;
      const ai = weekly
        ? await callStructured({
            orgId,
            feature: "weekly_briefs",
            model: "claude-sonnet-5-5",
            system: WEEKLY_BRIEF_SYSTEM,
            user: `${user}\n\n${buildSalesBlock({ overallGmvPer1k: input.sales!.overall, totalViews: input.sales!.totalViews, totalGmv: input.sales!.totalGmv, patterns: input.sales!.patterns, topSellers: input.sales!.topSellers })}${input.teardown.length ? `\n\n${findingsBlock(headlineFindings(input.teardown), input.teardownBasis)}` : ""}${input.expert ? `\n\n${expertBlock(input.expert)}` : ""}${input.market ? `\n\n${input.market}` : ""}${input.styles ? `\n\n${input.styles}` : ""}`,
            schema: WeeklyBriefBatchSchema,
            toolName: "write_weekly_briefs",
            toolDescription: "Write 3 ready-to-film weekly briefs, best first, grounded in what sold.",
            maxTokens: 6000,
            runId: ctx.run.id,
          })
        : await callStructured({
            orgId,
            feature: "creative_hypotheses",
            model: "claude-sonnet-5-5",
            system: HYPOTHESIS_SYSTEM,
            user: input.styles ? `${user}\n\n${input.styles}` : user,
            schema: HypothesisBatchSchema,
            toolName: "propose_hypotheses",
            toolDescription: "Propose 2-4 prioritized, falsifiable creative hypotheses for this product.",
            maxTokens: 4000,
            runId: ctx.run.id,
          });

      // 2. Guard each idea, map its references to real ids, save everything.
      const rows = ai.data.hypotheses.map((h, i) => {
        const gctx = { claims, banned, patternCount: patterns.length, exampleCount: examples.length };
        const g = "brief" in h && h.brief ? guardBrief(h as Parameters<typeof guardBrief>[0], gctx) : guardHypothesis(h, gctx);
        return {
          rank: i + 1,
          h,
          g,
          evidence_patterns: g.patternIdx.map((n) => patterns[n - 1]),
          evidence_video_ids: g.videoIdx.map((n) => examples[n - 1].id),
          sell: sellScore(h.treatment, input.scoreBrand, input.scoreMarket),
        };
      });

      await withOrg(orgId, async (tx) => {
        const [run] = await tx`select product_id from public.hypothesis_runs where id = ${hypothesisRunId}`;
        for (const r of rows) {
          await tx`
            insert into public.creative_hypotheses (
              org_id, product_id, hypothesis_run_id, rank, title, hypothesis, hook_type, format, demo_style, cta,
              control, primary_metric, example_hook_line, creative_outline, rationale, confidence, uncertainty, risks,
              claim_ids, evidence_patterns, evidence_video_ids, guard_status, guard_findings, source, brief,
              sell_multiplier, sell_confidence, sell_parts, score_version)
            values (
              ${orgId}, ${run.product_id}, ${hypothesisRunId}, ${r.rank}, ${r.h.title}, ${r.h.hypothesis},
              ${r.h.treatment.hook_type}, ${r.h.treatment.format}, ${r.h.treatment.demo_style}, ${r.h.treatment.cta},
              ${r.h.control}, ${r.h.primary_metric}, ${r.h.example_hook_line}, ${r.h.creative_outline}, ${r.h.rationale},
              ${Math.round(r.h.confidence * 100) / 100}, ${r.h.uncertainty}, ${r.h.risks}::text[],
              ${r.g.claimIds}::uuid[], ${tx.json(r.evidence_patterns as never)}, ${r.evidence_video_ids}::uuid[],
              ${r.g.status}, ${tx.json(r.g.findings as never)}, ${weekly ? "weekly_brief" : "ideas"},
              ${"brief" in r.h && r.h.brief ? tx.json({ ...(r.h.brief as object), sales_evidence: { overall_gmv_per_1k: input.sales?.overall ?? null, top: input.sales?.topSellers.slice(0, 3) ?? [] } } as never) : null},
              ${r.sell.multiplier}, ${r.sell.confidence}, ${tx.json(r.sell.parts as never)}, ${SCORE_VERSION})`;
        }
        await tx`
          update public.hypothesis_runs
          set status = 'completed', summary = ${ai.data.summary.slice(0, 1000)}, model = ${ai.model}, cost_usd = ${ai.costUsd},
              evidence = ${tx.json({ patterns, example_video_ids: examples.map((e) => e.id), sales: input.sales } as never)}, completed_at = now()
          where id = ${hypothesisRunId}`;
      });
      logger.log("Hypotheses written", { count: rows.length, blocked: rows.filter((r) => r.g.status === "blocked").length, cost: ai.costUsd });
      return { hypotheses: rows.length, costUsd: ai.costUsd };
    } catch (err) {
      const blocked = err instanceof AiBudgetError;
      const message = (err instanceof Error ? err.message : "Unknown error").slice(0, 500);
      await withOrg(orgId, (tx) => tx`
        update public.hypothesis_runs
        set status = ${blocked ? "blocked" : "failed"}, error = ${message}, completed_at = now()
        where id = ${hypothesisRunId}`).catch(() => undefined);
      if (blocked) return { blocked: message };
      throw err;
    }
  },
});
