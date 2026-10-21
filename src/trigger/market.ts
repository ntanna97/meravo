import { logger, schedules, task, wait } from "@trigger.dev/sdk";
import { ApifyClient } from "apify-client";
import { withWorker } from "../../lib/db/worker";
import { APIFY_ACTOR, buildActorInput, mapApifyItem, type VideoRow } from "../../lib/content/apify";
import { EST_RUN_USD, MARKET_ACTOR, dailyUnits, detectJumps, mapMarketProduct, marketMonthlyCapUsd, snapshotInput, todayNY, trackerEnabled, type Jump, type MarketProductRow } from "../../lib/market/sales";
import { fetchText, inBatches } from "../../lib/content/fetch-text";
import { vttToText } from "../../lib/content/apify";
import { buildTagPrompt, matchTags, TAG_SYSTEM, TAG_VERSION, TagBatchSchema } from "../../lib/content/tags";
import { AiBudgetError, callStructuredPlatform } from "../../lib/ai";
import { EST_LABEL_BATCH_USD, MARKET_LABEL_BATCH, MAX_LABELS_PER_RUN } from "../../lib/market/patterns";
import { EST_MATCH_USD, METHOD_VERSION, RESULTS_PER_SEARCH, attribute, brandName, jumpsToSearch, linkType, postedDayNY, productQuery, type Candidate } from "../../lib/market/attribution";

const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
type Tx = Parameters<Parameters<typeof withWorker>[0]>[0];

/** Platform money spent on the tracker this month (snapshots + video matching share one cap). */
async function marketSpent(tx: Tx): Promise<number> {
  const [{ spent }] = await tx`
    select (coalesce((select sum(cost_usd) from public.market_runs where created_at >= date_trunc('month', now())), 0)
          + coalesce((select sum(cost_usd) from public.market_match_runs where created_at >= date_trunc('month', now())), 0)
          + coalesce((select sum(cost_usd) from public.market_label_runs where created_at >= date_trunc('month', now())), 0))::float8 as spent`;
  return Number(spent);
}

// Daily snapshot of TikTok Shop's public "sold" counts for skincare products (DELIBERATE EXCEPTION, Neil
// 2026-10-21: public product pages via Apify, no shopper data). A shared market dataset with no brand in it,
// so it is written with withWorker (no brand declared); its RLS lets only the kitchen write these tables.
export const marketSnapshot = task({
  id: "market-snapshot",
  maxDuration: 1800,
  concurrency: { total: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ manual }: { manual?: boolean }, { ctx }) => {
    if (!trackerEnabled()) return { skipped: "SALES_TRACKER_ENABLED is not true" };
    const date = todayNY();
    const claimed = await withWorker(async (tx) => {
      const remaining = marketMonthlyCapUsd() - (await marketSpent(tx));
      if (remaining < EST_RUN_USD) {
        await tx`insert into public.market_runs (snapshot_date, status, error, run_id, completed_at)
                 values (${date}, 'skipped', ${`Monthly tracker budget used ($${marketMonthlyCapUsd()}).`}, ${ctx.run.id}, now())`;
        return null;
      }
      const [r] = await tx`
        insert into public.market_runs (snapshot_date, run_id) values (${date}, ${ctx.run.id})
        on conflict do nothing returning id`;
      return r ? { runId: r.id as string, remaining } : null;
    });
    if (!claimed) return { skipped: "budget used or today's snapshot already taken" };
    const finish = (status: "completed" | "failed", fields: { found?: number; added?: number; cost?: number; error?: string }) => withWorker((tx) => tx`
      update public.market_runs set status = ${status}, products_found = ${fields.found ?? 0}, new_products = ${fields.added ?? 0},
        cost_usd = ${fields.cost ?? 0}, error = ${fields.error?.slice(0, 500) ?? null}, completed_at = now()
      where id = ${claimed.runId}`);

    try {
      if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
      const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
      const started = await client.actor(MARKET_ACTOR).start(snapshotInput(), { maxTotalChargeUsd: Math.min(claimed.remaining, 1), memory: 1024 });
      await withWorker((tx) => tx`update public.market_runs set apify_run_id = ${started.id} where id = ${claimed.runId}`);
      let run = started;
      for (let i = 0; i < 80 && !TERMINAL.has(run.status); i++) {
        await wait.for({ seconds: 20 });
        run = (await client.run(started.id).get()) ?? run;
      }
      if (run.status !== "SUCCEEDED") throw new Error(`Apify run ended with status ${run.status}`);
      const items: Record<string, unknown>[] = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await client.dataset(run.defaultDatasetId).listItems({ offset, limit: 1000, clean: true });
        items.push(...(page.items as Record<string, unknown>[]));
        if (page.items.length < 1000) break;
      }
      const byId = new Map<string, MarketProductRow>();
      for (const it of items) { const p = mapMarketProduct(it); if (p && !byId.has(p.external_id)) byId.set(p.external_id, p); }
      const rows = [...byId.values()];
      const final = (await client.run(started.id).get()) ?? run;
      const cost = Number((final.usageTotalUsd ?? EST_RUN_USD).toFixed(4));

      const added = await withWorker(async (tx) => {
        let added = 0;
        for (const p of rows) {
          const [m] = await tx`
            insert into public.market_products (external_id, title, brand, shop_name, shop_external_id, categories, url, found_by,
              latest_sold_count, latest_price, currency, rating, review_count)
            values (${p.external_id}, ${p.title}, ${p.brand}, ${p.shop_name}, ${p.shop_external_id}, ${p.categories}, ${p.url}, ${p.found_by},
              ${p.sold_count}, ${p.price}, ${p.currency}, ${p.rating}, ${p.review_count})
            on conflict (external_id) do update set title = excluded.title, brand = coalesce(excluded.brand, market_products.brand),
              shop_name = coalesce(excluded.shop_name, market_products.shop_name), latest_sold_count = excluded.latest_sold_count,
              latest_price = excluded.latest_price, rating = excluded.rating, review_count = excluded.review_count, last_seen_at = now()
            returning id, (xmax = 0) as inserted`;
          if (m.inserted) added++;
          await tx`
            insert into public.market_snapshots (product_id, snapshot_date, sold_count, price, rating, review_count)
            values (${m.id}, ${date}, ${p.sold_count}, ${p.price}, ${p.rating}, ${p.review_count})
            on conflict (product_id, snapshot_date) do update set sold_count = excluded.sold_count, price = excluded.price,
              rating = excluded.rating, review_count = excluded.review_count, taken_at = now()`;
        }
        return added;
      });
      await finish("completed", { found: rows.length, added, cost });
      logger.log("Market snapshot saved", { date, products: rows.length, added, cost, manual: Boolean(manual) });
      // Then look for the videos behind any new sales jumps (its own budget check; does nothing without jumps).
      await marketMatchVideos.trigger({}, { idempotencyKey: `market-match-${date}${manual ? `-${ctx.run.id}` : ""}` });
      return { date, products: rows.length, added, cost };
    } catch (err) {
      await finish("failed", { error: err instanceof Error ? err.message : "Unknown error" }).catch(() => undefined);
      throw err;
    }
  },
});

// Every morning (New York). Does nothing until SALES_TRACKER_ENABLED=true is set in Trigger.dev.
export const dailyMarketSnapshot = schedules.task({
  id: "daily-market-snapshot",
  cron: { pattern: "30 6 * * *", timezone: "America/New_York" },
  maxDuration: 120,
  run: async () => {
    if (!trackerEnabled()) return { skipped: "tracker is switched off" };
    await marketSnapshot.trigger({}, { idempotencyKey: `market-${todayNY()}` });
    return { queued: todayNY() };
  },
});

const days = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Jumps per product over the recent snapshots (needs a week of "usual" before the window). */
async function recentJumps(tx: Tx, today: string, sinceDays = 30) {
  const snaps = await tx`
    select product_id, snapshot_date::text as d, sold_count::float8 as sold from public.market_snapshots
    where snapshot_date >= ${days(today, -sinceDays)}::date order by product_id, snapshot_date`;
  const by = new Map<string, { date: string; sold: number }[]>();
  for (const r of snaps) by.set(r.product_id as string, [...(by.get(r.product_id as string) ?? []), { date: r.d as string, sold: Number(r.sold) }]);
  return [...by.entries()].map(([productId, s]) => ({ productId, jumps: detectJumps(dailyUnits(s)) })).filter((p) => p.jumps.length);
}

/** Recompute every credit for these products' recent jumps from their linked videos. */
async function recomputeCredits(tx: Tx, byProduct: { productId: string; jumps: Jump[] }[]) {
  let n = 0;
  for (const p of byProduct) {
    const vids = await tx`
      select v.id::text as id, v.posted_at, v.views::float8 as views, l.link_type from public.market_product_videos l
      join public.content_videos v on v.id = l.video_id where l.product_id = ${p.productId}`;
    if (!vids.length) continue;
    const cands: Candidate[] = vids.map((v) => ({
      videoId: v.id as string, postedDay: postedDayNY(v.posted_at ? new Date(v.posted_at as string).toISOString() : null),
      views: v.views === null ? null : Number(v.views), link: v.link_type as "anchor" | "search",
    }));
    for (const j of p.jumps) {
      for (const c of attribute(j, cands)) {
        await tx`
          insert into public.market_video_credits (product_id, video_id, jump_date, extra_units, share, est_units, confidence, candidates, method)
          values (${p.productId}, ${c.videoId}, ${c.jumpDate}, ${c.extraUnits}, ${c.share}, ${c.estUnits}, ${c.confidence}, ${c.candidates}, ${METHOD_VERSION})
          on conflict (product_id, video_id, jump_date) do update set extra_units = excluded.extra_units, share = excluded.share,
            est_units = excluded.est_units, confidence = excluded.confidence, candidates = excluded.candidates, method = excluded.method, updated_at = now()`;
        n++;
      }
    }
  }
  return n;
}

// Step 45: for each new sales jump, search TikTok for recent videos about that product (the same public video
// scraper as the Content library; text and numbers only, no video files) and keep only videos that link to the
// exact product, or link to a TikTok Shop product and name the brand. Then share each jump's extra units between
// the videos posted in the 3 days before it. Shared market data (no brand), written with withWorker.
export const marketMatchVideos = task({
  id: "market-match-videos",
  maxDuration: 1800,
  concurrency: { total: 1 },
  retry: { maxAttempts: 1 },
  run: async (_: Record<string, never>, { ctx }) => {
    if (!trackerEnabled()) return { skipped: "SALES_TRACKER_ENABLED is not true" };
    const today = todayNY();
    const plan = await withWorker(async (tx) => {
      const jumps = await recentJumps(tx, today);
      const searched = await tx`select product_id::text as p, jump_date::text as d from public.market_jump_searches where jump_date >= ${days(today, -30)}::date`;
      const picks = jumpsToSearch(jumps, new Set(searched.map((r) => `${r.p}|${r.d}`)), today);
      if (!picks.length) return { picks, jumps, products: [] as { id: string; external_id: string; title: string; brand: string | null }[], runId: null, remaining: 0 };
      const remaining = marketMonthlyCapUsd() - (await marketSpent(tx));
      if (remaining < EST_MATCH_USD) {
        await tx`insert into public.market_match_runs (status, error, run_id, completed_at)
                 values ('skipped', ${`Monthly tracker budget used ($${marketMonthlyCapUsd()}).`}, ${ctx.run.id}, now())`;
        return null;
      }
      const ids = [...new Set(picks.map((p) => p.productId))];
      const products = (await tx`select id::text as id, external_id, title, brand, shop_name from public.market_products where id = any(${ids}::uuid[])`)
        .map((r) => ({ id: r.id as string, external_id: r.external_id as string, title: r.title as string, brand: brandName(r.brand as string | null, r.shop_name as string | null) }));
      const [run] = await tx`insert into public.market_match_runs (run_id) values (${ctx.run.id}) returning id`;
      return { picks, jumps, products, runId: run.id as string, remaining };
    });
    if (!plan) return { skipped: "monthly tracker budget used" };
    if (!plan.runId) {
      // No new jumps to search, but newly linked videos may still change older credits.
      const credits = await withWorker((tx) => recomputeCredits(tx, plan.jumps));
      return { searched: 0, credits };
    }
    const runId = plan.runId;
    const finish = (status: "completed" | "failed", f: { jumps?: number; linked?: number; credits?: number; cost?: number; error?: string }) => withWorker((tx) => tx`
      update public.market_match_runs set status = ${status}, jumps_searched = ${f.jumps ?? 0}, videos_linked = ${f.linked ?? 0},
        credits = ${f.credits ?? 0}, cost_usd = ${f.cost ?? 0}, error = ${f.error?.slice(0, 500) ?? null}, completed_at = now()
      where id = ${runId}`);

    try {
      if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
      // One search per product (a product can have several jumps; one search covers them all).
      const byQuery = new Map<string, typeof plan.products>();
      for (const p of plan.products) {
        const q = productQuery(p.title, p.brand);
        if (q.length >= 3) byQuery.set(q, [...(byQuery.get(q) ?? []), p]);
      }
      const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
      const input = buildActorInput({ query_type: "keyword", terms: [...byQuery.keys()], per_term: RESULTS_PER_SEARCH, sort: "relevant", date_range: "month", depth: "standard" });
      const started = await client.actor(APIFY_ACTOR).start(input, { maxTotalChargeUsd: Math.min(plan.remaining, 1), memory: 1024 });
      await withWorker((tx) => tx`update public.market_match_runs set apify_run_id = ${started.id} where id = ${runId}`);
      let run = started;
      for (let i = 0; i < 80 && !TERMINAL.has(run.status); i++) {
        await wait.for({ seconds: 20 });
        run = (await client.run(started.id).get()) ?? run;
      }
      if (run.status !== "SUCCEEDED") throw new Error(`Apify run ended with status ${run.status}`);
      const page = await client.dataset(run.defaultDatasetId).listItems({ limit: 1000, clean: true });
      const found: { row: VideoRow; productId: string; link: "anchor" | "search"; query: string }[] = [];
      for (const item of page.items as Record<string, unknown>[]) {
        const row = mapApifyItem(item);
        if (!row || row.is_slideshow) continue;
        const query = String(item.searchQuery ?? "");
        // Check the products searched for, plus an exact-id match on any other product in this run.
        for (const p of plan.products) {
          const link = linkType(row, p.external_id, (byQuery.get(query) ?? []).some((x) => x.id === p.id) ? p.brand : null);
          if (link) found.push({ row, productId: p.id, link, query });
        }
      }
      const final = (await client.run(started.id).get()) ?? run;
      const cost = Number((final.usageTotalUsd ?? EST_MATCH_USD).toFixed(4));
      // Spoken scripts (subtitles) for the linked videos only, so their labels aren't caption-only guesses.
      const transcripts = new Map<string, string>();
      const withSubs = [...new Map(found.filter((f) => f.row.subtitle_url).map((f) => [f.row.external_id, f.row])).values()];
      await inBatches(withSubs, 8, async (r) => {
        const vtt = await fetchText(r.subtitle_url!);
        const text = vtt ? vttToText(vtt) : "";
        if (text) transcripts.set(r.external_id, text);
      });

      const result = await withWorker(async (tx) => {
        let linked = 0;
        for (const f of found) {
          const r = f.row;
          const [v] = await tx`
            insert into public.content_videos (
              external_id, url, caption, language, posted_at, duration_s, is_ad, is_sponsored, is_slideshow,
              has_shop_product, location, hashtags, mentions, effects, author_handle, author_name, author_verified,
              author_followers, author_total_likes, author_video_count, author_is_seller, author_bio, music_name,
              music_author, music_original, views, likes, comments, shares, saves, cover_url, raw, transcript, transcript_source)
            values (
              ${r.external_id}, ${r.url}, ${r.caption}, ${r.language}, ${r.posted_at}, ${r.duration_s}, ${r.is_ad},
              ${r.is_sponsored}, ${r.is_slideshow}, ${r.has_shop_product}, ${r.location}, ${r.hashtags}, ${r.mentions},
              ${r.effects}, ${r.author_handle}, ${r.author_name}, ${r.author_verified}, ${r.author_followers},
              ${r.author_total_likes}, ${r.author_video_count}, ${r.author_is_seller}, ${r.author_bio}, ${r.music_name},
              ${r.music_author}, ${r.music_original}, ${r.views}, ${r.likes}, ${r.comments}, ${r.shares}, ${r.saves},
              ${r.cover_url}, ${tx.json(r.raw as never)}, ${transcripts.get(r.external_id) ?? null}, ${transcripts.has(r.external_id) ? "subtitles" : null})
            on conflict (platform, external_id) do update set
              caption = excluded.caption, views = excluded.views, likes = excluded.likes, comments = excluded.comments,
              shares = excluded.shares, saves = excluded.saves, has_shop_product = excluded.has_shop_product,
              cover_url = excluded.cover_url, raw = excluded.raw, last_refreshed_at = now(),
              transcript = coalesce(excluded.transcript, content_videos.transcript),
              transcript_source = coalesce(excluded.transcript_source, content_videos.transcript_source)
            returning id`;
          const [l] = await tx`
            insert into public.market_product_videos (product_id, video_id, link_type, matched_query)
            values (${f.productId}, ${v.id}, ${f.link}, ${f.query.slice(0, 100) || null})
            on conflict (product_id, video_id) do update set link_type = case when excluded.link_type = 'anchor' then 'anchor' else market_product_videos.link_type end
            returning (xmax = 0) as inserted`;
          if (l.inserted) linked++;
        }
        for (const p of plan.picks) {
          const n = found.filter((f) => f.productId === p.productId).length;
          await tx`insert into public.market_jump_searches (product_id, jump_date, videos_found) values (${p.productId}, ${p.jump.date}, ${n})
                   on conflict (product_id, jump_date) do nothing`;
        }
        const credits = await recomputeCredits(tx, plan.jumps);
        return { linked, credits };
      });
      await finish("completed", { jumps: plan.picks.length, linked: result.linked, credits: result.credits, cost });
      logger.log("Jump videos matched", { jumps: plan.picks.length, ...result, cost });
      if (result.credits > 0) await marketLabelVideos.trigger({}, { idempotencyKey: `market-label-${today}-${runId}` });
      return { jumps: plan.picks.length, ...result, cost };
    } catch (err) {
      await finish("failed", { error: err instanceof Error ? err.message : "Unknown error" }).catch(() => undefined);
      throw err;
    }
  },
});

// Step 46: label the videos credited with sales (hook, format, creator type…) so "What sells in skincare" can
// compare units per 1,000 views by label. Labels are the library's shared ones: a video already labelled (by any
// brand's collection) is reused for free. Platform AI spend (no brand): recorded in market_label_runs and capped
// by the tracker's monthly budget.
export const marketLabelVideos = task({
  id: "market-label-videos",
  maxDuration: 1800,
  concurrency: { total: 1 },
  retry: { maxAttempts: 1 },
  run: async (_: Record<string, never>, { ctx }) => {
    if (!trackerEnabled()) return { skipped: "SALES_TRACKER_ENABLED is not true" };
    const claimed = await withWorker(async (tx) => {
      await tx`update public.market_label_runs set status = 'failed', error = 'Stopped without finishing.', completed_at = now()
               where status = 'running' and created_at < now() - interval '1 hour'`;
      const videos = await tx`
        select v.id, v.caption, v.hashtags, v.transcript, v.top_comments, v.duration_s, v.has_shop_product, v.author_bio
        from (select video_id, sum(est_units) as units from public.market_video_credits group by video_id) c
        join public.content_videos v on v.id = c.video_id
        left join public.content_video_tags t on t.video_id = v.id
        where t.video_id is null or t.tag_version < ${TAG_VERSION}
        order by c.units desc limit ${MAX_LABELS_PER_RUN}`;
      if (!videos.length) return null;
      const remaining = marketMonthlyCapUsd() - (await marketSpent(tx));
      if (remaining < EST_LABEL_BATCH_USD) {
        await tx`insert into public.market_label_runs (status, error, run_id, completed_at)
                 values ('skipped', ${`Monthly tracker budget used ($${marketMonthlyCapUsd()}).`}, ${ctx.run.id}, now())`;
        return null;
      }
      const [r] = await tx`insert into public.market_label_runs (to_label, run_id) values (${videos.length}, ${ctx.run.id})
                           on conflict do nothing returning id`;
      return r ? { runId: r.id as string, videos } : null;
    });
    if (!claimed) return { skipped: "nothing to label, budget used, or already running" };
    const { runId } = claimed;
    let labelled = 0;
    let cost = 0;
    try {
      for (let i = 0; i < claimed.videos.length; i += MARKET_LABEL_BATCH) {
        const batch = claimed.videos.slice(i, i + MARKET_LABEL_BATCH) as unknown as (Parameters<typeof buildTagPrompt>[0][number] & { id: string })[];
        const remaining = marketMonthlyCapUsd() - (await withWorker((tx) => marketSpent(tx)));
        const ai = await callStructuredPlatform({
          feature: "market_labels",
          model: "claude-haiku-5-5",
          system: TAG_SYSTEM,
          user: buildTagPrompt(batch),
          schema: TagBatchSchema,
          toolName: "label_videos",
          toolDescription: "Return one label object per video, matched by ref.",
          maxTokens: 6000,
          runId: ctx.run.id,
          remainingUsd: remaining - EST_LABEL_BATCH_USD,
          record: async (r) => {
            cost += r.cost;
            await withWorker((tx) => tx`update public.market_label_runs set cost_usd = ${Number(cost.toFixed(4))} where id = ${runId}`);
          },
        });
        const matched = matchTags(batch, ai.data.videos);
        await withWorker(async (tx) => {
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
          labelled += matched.length;
          await tx`update public.market_label_runs set labelled = ${labelled} where id = ${runId}`;
        });
      }
      await withWorker((tx) => tx`update public.market_label_runs set status = 'completed', completed_at = now() where id = ${runId}`);
      logger.log("Market videos labelled", { labelled, of: claimed.videos.length, cost });
      return { labelled, cost };
    } catch (err) {
      const budget = err instanceof AiBudgetError;
      await withWorker((tx) => tx`
        update public.market_label_runs set status = ${budget ? "skipped" : "failed"},
          error = ${(err instanceof Error ? err.message : "Unknown error").slice(0, 500)}, completed_at = now()
        where id = ${runId}`).catch(() => undefined);
      if (budget) return { stopped: "budget", labelled };
      throw err;
    }
  },
});
