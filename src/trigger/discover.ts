import { logger, schedules, task, wait } from "@trigger.dev/sdk";
import { ApifyClient } from "apify-client";
import { withOrg, withWorker } from "../../lib/db/worker";
import { isDemoOrg } from "../../lib/ai";
import { collectMonthlyCapUsd, PRICE_PER_RESULT_USD } from "../../lib/content/apify";
import {
  CC_ACTOR, CC_PRICE_USD, KEEP_DAYS, KEEP_TOP_ADS, feedCostEstimate, feedPlan, isoWeek, mapAd, pickTrending,
  suggestTags, topAdsInput, trendingInput, type AdRow,
} from "../../lib/discover/discover";
import { forgetAdFiles, keepAd } from "../../lib/discover/media";
import { collectContent } from "./collect-content";

const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function apify() {
  if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
  return new ApifyClient({ token: process.env.APIFY_TOKEN });
}

/** Runs the Creative Center actor with a spending ceiling and returns its items + real cost. */
async function runCreativeCenter(input: Record<string, unknown>, ceilingUsd: number) {
  const client = apify();
  const started = await client.actor(CC_ACTOR).start(input, { maxTotalChargeUsd: Math.max(ceilingUsd, 0.02), memory: 1024 });
  let run = started;
  for (let i = 0; i < 45 && !TERMINAL.has(run.status); i++) {
    await wait.for({ seconds: 20 });
    run = (await client.run(started.id).get()) ?? run;
  }
  if (run.status !== "SUCCEEDED") throw new Error(`Creative Center run ended with status ${run.status}`);
  const page = await client.dataset(run.defaultDatasetId).listItems({ limit: 500, clean: true });
  const final = (await client.run(started.id).get()) ?? run;
  return { items: page.items as Record<string, unknown>[], cost: Number((final.usageTotalUsd ?? ceilingUsd).toFixed(6)) };
}

async function apifySpentThisMonth(orgId: string) {
  const [{ spent }] = await withOrg(orgId, (tx) => tx`
    select coalesce(sum(cost_usd), 0)::float8 as spent from public.cost_ledger
    where provider = 'apify' and created_at >= date_trunc('month', now())`);
  return Number(spent);
}

// One brand's weekly refresh: this week's trending hashtags, then four collections (category videos,
// all-of-TikTok videos, category ads, all-industry ads). Each collection checks the budget again itself.
export const refreshTopContent = task({
  id: "refresh-top-content",
  maxDuration: 900,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ orgId }: { orgId: string }, { ctx }) => {
    if (!UUID.test(orgId)) throw new Error("Bad brand id");
    if (await isDemoOrg(orgId)) return { blocked: "demo brand" };
    const setup = await withOrg(orgId, async (tx) => {
      const [s] = await tx`select category_tags, ad_keyword, region from public.discover_settings where org_id = ${orgId}`;
      const cats = await tx`select distinct category from public.products where category is not null limit 20`;
      return s ? { s, suggested: suggestTags(cats.map((c) => c.category as string)) } : null;
    });
    if (!setup) return { skipped: "not set up" };
    const cap = collectMonthlyCapUsd();
    const draft = feedPlan({ category_tags: setup.s.category_tags, ad_keyword: setup.s.ad_keyword }, setup.suggested, []);
    const remaining = cap - (await apifySpentThisMonth(orgId));
    if (feedCostEstimate(draft, PRICE_PER_RESULT_USD.standard) > remaining) {
      logger.warn("Top content skipped: monthly collection budget", { remaining });
      return { blocked: "budget" };
    }

    // This week's trending hashtags from Creative Center (cheap). If it fails, broad shopping tags still run.
    let trending: string[] = [];
    try {
      const { items, cost } = await runCreativeCenter(trendingInput(setup.s.region), 20 * CC_PRICE_USD.trend);
      trending = pickTrending(items);
      await withOrg(orgId, (tx) => tx`
        insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, run_id)
        values (${orgId}, 'top_content_trends', 'apify', ${CC_ACTOR}, 0, 0, ${cost}, ${ctx.run.id})`);
    } catch (err) {
      logger.warn("Trending hashtags unavailable this week", { error: err instanceof Error ? err.message : String(err) });
    }

    const plan = feedPlan({ category_tags: setup.s.category_tags, ad_keyword: setup.s.ad_keyword }, setup.suggested, trending);
    const created = await withOrg(orgId, async (tx) => {
      const out: { id: string; type: string }[] = [];
      for (const p of plan) {
        const [c] = await tx`
          insert into public.content_collections (org_id, name, query_type, terms, per_term, sort, date_range, depth, purpose, created_by)
          values (${orgId}, ${p.name}, ${p.query_type}, ${p.terms}, ${p.per_term}, 'most_liked', 'week', 'standard', ${p.purpose}, null)
          returning id`;
        out.push({ id: c.id as string, type: p.query_type });
      }
      await tx`update public.discover_settings set last_refresh_at = now() where org_id = ${orgId}`;
      return out;
    });
    for (const c of created) {
      const opts = { concurrencyKey: orgId, idempotencyKey: `collect-${c.id}`, tags: [`org_${orgId}`] };
      if (c.type === "top_ads") await collectTopAds.trigger({ collectionId: c.id, orgId }, opts);
      else await collectContent.trigger({ collectionId: c.id, orgId }, opts);
    }
    return { trending, collections: created.length };
  },
});

// One Top ads collection: Creative Center's most-liked ads this week, saved to the shared ad library,
// linked to this brand, with the top ones' videos kept privately for KEEP_DAYS.
export const collectTopAds = task({
  id: "collect-top-ads",
  maxDuration: 1200,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ collectionId, orgId }: { collectionId: string; orgId: string }, { ctx }) => {
    const claimed = await withOrg(orgId, async (tx) => {
      const [c] = await tx`select status, query_type, purpose, terms, per_term from public.content_collections where id = ${collectionId} for update`;
      if (!c || c.status !== "pending" || c.query_type !== "top_ads") return null;
      const [s] = await tx`select region from public.discover_settings where org_id = ${orgId}`;
      await tx`update public.content_collections set status = 'running', run_id = ${ctx.run.id} where id = ${collectionId}`;
      return { c, region: (s?.region as string) ?? "US" };
    });
    if (!claimed) return { skipped: "already handled" };
    const fail = (status: "failed" | "blocked", message: string) => withOrg(orgId, (tx) => tx`
      update public.content_collections set status = ${status}, error = ${message.slice(0, 500)}, completed_at = now() where id = ${collectionId}`).catch(() => undefined);
    if (await isDemoOrg(orgId)) { await fail("blocked", "Data collection is switched off for the demo brand."); return { blocked: true }; }

    const max = Number(claimed.c.per_term);
    const estimate = max * CC_PRICE_USD.ad;
    const remaining = collectMonthlyCapUsd() - (await apifySpentThisMonth(orgId));
    if (estimate > remaining) {
      await fail("blocked", `This month's collection budget is used up ($${Math.max(remaining, 0).toFixed(2)} left).`);
      return { blocked: true };
    }
    try {
      const keyword = claimed.c.purpose === "feed_ads_all" ? null : (claimed.c.terms as string[])[0];
      const { items, cost } = await runCreativeCenter(topAdsInput(claimed.region, keyword, max), Math.min(remaining, estimate * 1.5));
      const rows = items.map(mapAd).filter((r): r is AdRow => r !== null);
      const saved = await withOrg(orgId, async (tx) => {
        let added = 0;
        const out: { id: string; rank: number; row: AdRow; kept: boolean }[] = [];
        for (const [i, r] of rows.entries()) {
          const [a] = await tx`
            insert into public.top_ads (external_id, brand_name, title, industry_key, objective, likes, comments, shares, ctr_score,
              cost_tier, duration_s, landing_page, keywords, country_codes, details_url, raw)
            values (${r.external_id}, ${r.brand_name}, ${r.title}, ${r.industry_key}, ${r.objective}, ${r.likes}, ${r.comments},
              ${r.shares}, ${r.ctr_score}, ${r.cost_tier}, ${r.duration_s}, ${r.landing_page}, ${r.keywords}, ${r.country_codes},
              ${r.details_url}, ${tx.json(r.raw as never)})
            on conflict (external_id) do update set likes = excluded.likes, comments = excluded.comments, shares = excluded.shares,
              ctr_score = excluded.ctr_score, cost_tier = excluded.cost_tier, raw = excluded.raw,
              landing_page = coalesce(excluded.landing_page, top_ads.landing_page), last_refreshed_at = now()
            returning id, (xmax = 0) as inserted, video_path is not null and kept_until > now() + interval '7 days' as kept`;
          if (a.inserted) added++;
          await tx`insert into public.top_ad_items (org_id, collection_id, ad_id, rank) values (${orgId}, ${collectionId}, ${a.id}, ${i + 1}) on conflict do nothing`;
          out.push({ id: a.id as string, rank: i + 1, row: r, kept: Boolean(a.kept) });
        }
        await tx`
          insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, run_id)
          values (${orgId}, 'top_ads', 'apify', ${CC_ACTOR}, 0, 0, ${cost}, ${ctx.run.id})`;
        await tx`update public.content_collections set status = 'completed', found_count = ${rows.length}, new_count = ${added},
                   cost_usd = ${cost}, completed_at = now() where id = ${collectionId}`;
        return { added, out };
      });

      // Keep the top ads' videos (their links expire within ~2 days), shared across brands.
      let kept = 0;
      for (const a of saved.out.filter((x) => x.rank <= KEEP_TOP_ADS)) {
        if (a.kept) {
          await withOrg(orgId, (tx) => tx`update public.top_ads set kept_until = now() + make_interval(days => ${KEEP_DAYS}) where id = ${a.id}`);
          continue;
        }
        if (!a.row.video_url) continue;
        const files = await keepAd(a.id, a.row.video_url, a.row.cover_url).catch(() => null);
        if (!files) continue;
        kept++;
        await withOrg(orgId, (tx) => tx`
          update public.top_ads set video_path = ${files.videoPath}, cover_path = ${files.coverPath},
            kept_until = now() + make_interval(days => ${KEEP_DAYS}) where id = ${a.id}`);
      }
      logger.log("Top ads saved", { found: rows.length, added: saved.added, kept });
      return { found: rows.length, added: saved.added, kept };
    } catch (err) {
      await fail("failed", err instanceof Error ? err.message : "Unknown error");
      throw err;
    }
  },
});

// Mondays 7am (New York): refresh every brand that switched the feed on. One refresh per brand per week.
export const weeklyTopContent = schedules.task({
  id: "weekly-top-content",
  cron: { pattern: "0 7 * * 1", timezone: "America/New_York" },
  maxDuration: 300,
  run: async () => {
    const brands = await withWorker((tx) => tx`select public.discover_brands() as org_id`);
    const week = isoWeek(new Date());
    for (const b of brands) {
      const orgId = b.org_id as string;
      await refreshTopContent.trigger({ orgId }, { concurrencyKey: orgId, idempotencyKey: `top-content-${orgId}-${week}`, tags: [`org_${orgId}`] });
    }
    return { brands: brands.length, week };
  },
});

// Daily: delete kept ad videos whose 14 days are up (the ad's text and numbers stay).
export const forgetOldAdVideos = schedules.task({
  id: "forget-old-ad-videos",
  cron: { pattern: "30 3 * * *", timezone: "America/New_York" },
  maxDuration: 300,
  run: async () => {
    const due = await withWorker((tx) => tx`
      select id, video_path, cover_path from public.top_ads where video_path is not null and kept_until < now() limit 500`);
    if (!due.length) return { deleted: 0 };
    await forgetAdFiles(due.flatMap((d) => [d.video_path as string, d.cover_path as string | null].filter((p): p is string => !!p)));
    const ids = due.map((d) => d.id as string);
    await withWorker((tx) => tx`update public.top_ads set video_path = null, cover_path = null, kept_until = null where id = any(${ids}::uuid[])`);
    return { deleted: due.length };
  },
});
