import path from "node:path";
import { logger, task } from "@trigger.dev/sdk";
import { ApifyClient } from "apify-client";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, isDemoOrg, monthSpendUsd } from "../../lib/ai";
import { monthlyCapUsd } from "../../lib/ai/pricing";
import { collectMonthlyCapUsd } from "../../lib/content/apify";
import { TEARDOWN_VERSION } from "../../lib/teardown/schema";
import { chooseBasis, cohorts, compare, competitorCohorts, libraryAsVideos, pickVideos, SELECT, tiktokUrl, type Basis, type LibraryVideo, type TeardownForCompare, type VideoSales } from "../../lib/teardown/compare";
import { cleanup, download, workDir } from "../../lib/teardown/media";
import { readAdVideo } from "../../lib/discover/media";
import { analyseFile, EST_AI_PER_VIDEO, EST_APIFY_PER_VIDEO, fetchTikTokFiles, MAX_SECONDS, MODEL, safe } from "./teardown-core";

type Payload = { teardownRunId: string; orgId: string };
type Claimed = { id: string; status: string; competitor_id: string | null; kind: "auto" | "picked"; picked_videos: string[]; picked_ads: string[] };

function apifyClient() {
  if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
  return new ApifyClient({ token: process.env.APIFY_TOKEN });
}

/** Downloads one TikTok file that the Apify run fetched, checking its length. */
async function downloadFetched(item: Record<string, unknown> | undefined, file: string) {
  const media = item && Array.isArray(item.mediaUrls) ? String(item.mediaUrls[0] ?? "") : "";
  if (!media) throw new Error("TikTok didn't return this video (it may be private, deleted or region-locked).");
  const seconds = Number((item!.videoMeta as Record<string, unknown> | undefined)?.duration ?? 0);
  if (seconds > MAX_SECONDS) throw new Error(`Video is ${Math.round(seconds)}s long; teardowns cover videos up to ${MAX_SECONDS}s.`);
  const host = new URL(media).hostname;
  await download(media, file, host.endsWith("apify.com") ? { Authorization: `Bearer ${process.env.APIFY_TOKEN}` } : {});
  return seconds || null;
}

// Breaks down videos second by second. Automatic runs pick the brand's best sellers and weaker videos (or a
// competitor's top videos); picked runs break down up to 4 videos/ads the brand chose. Videos are downloaded
// (Apify) or read from the kept ad copy, analysed (Gemini), cut into a few still frames (FFmpeg) and the
// downloaded file is deleted: from the temporary folder, Apify's storage and Google. Only the written teardown
// and the frames are kept, privately, for this brand (Neil, 2026-10-20).
export const runTeardowns = task({
  id: "run-teardowns",
  maxDuration: 3600,
  machine: "small-2x",
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ teardownRunId, orgId }: Payload, { ctx }) => {
    const fail = (status: "failed" | "blocked", message: string) =>
      withOrg(orgId, (tx) => tx`update public.teardown_runs set status = ${status}, error = ${message.slice(0, 500)}, completed_at = now() where id = ${teardownRunId}`)
        .catch(() => undefined);

    // 1. Claim the job.
    const run = await withOrg(orgId, async (tx) => {
      const [r] = await tx`select id, status, competitor_id, kind, picked_videos, picked_ads from public.teardown_runs where id = ${teardownRunId} for update`;
      if (!r || r.status !== "pending") return null;
      await tx`update public.teardown_runs set status = 'running', run_id = ${ctx.run.id} where id = ${teardownRunId}`;
      return r as unknown as Claimed;
    });
    if (!run) return { skipped: "already handled" };
    if (await isDemoOrg(orgId)) { await fail("blocked", "Teardowns are switched off for the demo brand."); return { blocked: true }; }
    if (run.kind === "picked") return runPicked(orgId, teardownRunId, run, ctx.run.id, fail);

    // 2. Choose the videos.
    const claimed = await withOrg(orgId, async (tx) => {
      const videos = (await tx`
        select video_ref, tiktok_id, creator, caption, product_id, views::float8 as views, gmv_usd::float8 as gmv_usd
        from public.shop_videos_latest(${orgId}::uuid, null)`) as unknown as (VideoSales & { product_id: string | null })[];
      // Public mode source: the brand's Content library (public videos its collections found). Slideshows can't be watched.
      const library = (await tx`
        select distinct on (v.id) v.external_id, v.author_handle, v.caption, coalesce(v.views, 0)::float8 as views,
          (coalesce(v.likes, 0) + coalesce(v.comments, 0) + coalesce(v.shares, 0) + coalesce(v.saves, 0))::float8 as engagements,
          v.engagement_rate::float8 as engagement_rate
        from public.content_collection_items i join public.content_videos v on v.id = i.video_id
        join public.content_collections c on c.id = i.collection_id
        where coalesce(v.is_slideshow, false) = false
          and c.competitor_id is not distinct from ${run.competitor_id ?? null}::uuid`) as unknown as LibraryVideo[];
      const competitor = run.competitor_id
        ? ((await tx`select id, name, handle from public.brand_competitors where id = ${run.competitor_id}`)[0] as { id: string; name: string; handle: string } | undefined) ?? null
        : null;
      const recent = await tx`
        select distinct video_ref from public.creative_teardowns
        where status = 'completed' and version = ${TEARDOWN_VERSION} and cohort <> 'picked' and created_at > now() - make_interval(days => ${SELECT.refreshDays})`;
      const [{ apify }] = await tx`
        select coalesce(sum(cost_usd), 0)::float8 as apify from public.cost_ledger
        where provider = 'apify' and created_at >= date_trunc('month', now())`;
      return { competitor, videos, library, recent: new Set(recent.map((x) => x.video_ref as string)), apifySpent: Number(apify) };
    });

    // Rank by sales when the brand has a TikTok Shop export; otherwise by public reach + engagement.
    // Competitor runs always use the rival's collected public videos, ranked by engagement.
    const competitorId = claimed.competitor?.id ?? null;
    const libraryVideos = libraryAsVideos(claimed.library);
    const basis: Basis | null = competitorId ? (libraryVideos.length >= 3 ? "engagement" : null) : chooseBasis(claimed.videos, libraryVideos);
    if (!basis) {
      await fail("blocked", competitorId
        ? "Not enough of this competitor's videos yet. Collect their videos first."
        : "Not enough videos yet. Upload your TikTok Shop video export (Weekly briefs), or collect public videos in the Content library first.");
      return { blocked: true };
    }
    const pool: (VideoSales & { product_id?: string | null; engagement_rate?: number | null })[] = basis === "sales" ? claimed.videos : libraryVideos;
    await withOrg(orgId, (tx) => tx`update public.teardown_runs set basis = ${basis} where id = ${teardownRunId}`);
    let picks = competitorId
      ? pickVideos(pool, claimed.recent, SELECT.competitorTop, SELECT.competitorTop, 0)
      : pickVideos(pool, claimed.recent);
    if (!picks.length) {
      await finish(orgId, teardownRunId, pool, 0, 0, 0, competitorId);
      return { analysed: 0, note: "Nothing new to break down" };
    }
    // Fit the run inside both monthly budgets (AI and data collection).
    const aiLeft = monthlyCapUsd() - (await monthSpendUsd(orgId));
    const apifyLeft = collectMonthlyCapUsd() - claimed.apifySpent;
    const affordable = Math.floor(Math.min(aiLeft / EST_AI_PER_VIDEO, apifyLeft / EST_APIFY_PER_VIDEO));
    if (affordable < 1) {
      await fail("blocked", "This month's AI or collection budget is used up. Breakdowns start again next month, or raise the budget.");
      return { blocked: true };
    }
    picks = picks.slice(0, affordable);
    await withOrg(orgId, (tx) => tx`update public.teardown_runs set planned = ${picks.length} where id = ${teardownRunId}`);

    let done = 0, failed = 0, cost = 0;
    const client = apifyClient();
    let storeId: string | null = null;
    let datasetId: string | null = null;
    try {
      // 3. One Apify run fetches every chosen video file.
      const fetched = await fetchTikTokFiles(client, picks.map((p) => tiktokUrl(p.tiktok_id!, p.creator)),
        Math.min(apifyLeft, picks.length * EST_APIFY_PER_VIDEO + 0.05), orgId, ctx.run.id)
        .catch((err) => { ({ storeId, datasetId } = (err as { cleanup?: { storeId: string | null; datasetId: string | null } }).cleanup ?? { storeId, datasetId }); throw err; });
      ({ storeId, datasetId } = fetched);
      cost += fetched.cost;

      // 4. One video at a time: download → Gemini → frames → save → delete the file.
      for (const p of picks) {
        const [row] = await withOrg(orgId, (tx) => tx`
          insert into public.creative_teardowns (org_id, run_id, competitor_id, video_ref, tiktok_id, creator, caption, product_id, views, gmv_usd, engagement_rate, cohort, version, model)
          values (${orgId}, ${teardownRunId}, ${competitorId}, ${p.video_ref}, ${p.tiktok_id}, ${p.creator ? p.creator.slice(0, 100) : null}, ${p.caption ? p.caption.slice(0, 1000) : null},
                  ${basis === "sales" ? (p as { product_id?: string | null }).product_id ?? null : null}, ${Math.round(p.views)},
                  ${basis === "sales" ? p.gmv_usd : 0}, ${basis === "engagement" ? (p as { engagement_rate?: number | null }).engagement_rate ?? null : null},
                  ${p.cohort}, ${TEARDOWN_VERSION}, ${MODEL})
          returning id`);
        const teardownId = row.id as string;
        const dir = await workDir();
        try {
          const file = path.join(dir, "video.mp4");
          const seconds = await downloadFetched(fetched.byId.get(p.tiktok_id!), file);
          cost += await analyseFile({ orgId, teardownId, file, dir, seconds, runId: ctx.run.id,
            facts: { views: p.views, gmv: basis === "sales" ? p.gmv_usd : null, creator: p.creator, caption: p.caption } });
          done++;
        } catch (err) {
          failed++;
          await withOrg(orgId, (tx) => tx`update public.creative_teardowns set status = 'failed', error = ${safe(err)}, completed_at = now() where id = ${teardownId}`);
          logger.warn("Teardown failed", { video: p.video_ref, reason: safe(err) });
          if (err instanceof AiBudgetError) break; // budget reached: stop, keep what's done
        } finally {
          await cleanup(dir); // the video file never outlives this loop
          await withOrg(orgId, (tx) => tx`update public.teardown_runs set done = ${done}, failed = ${failed}, cost_usd = ${cost} where id = ${teardownRunId}`);
        }
      }
    } catch (err) {
      await fail("failed", safe(err));
      throw err;
    } finally {
      // Delete the downloaded videos from Apify's storage too.
      if (storeId) await client.keyValueStore(storeId).delete().catch(() => logger.warn("Couldn't delete Apify video store"));
      if (datasetId) await client.dataset(datasetId).delete().catch(() => undefined);
    }

    await finish(orgId, teardownRunId, pool, done, failed, cost, competitorId);
    logger.log("Teardowns done", { done, failed, cost });
    return { done, failed, costUsd: cost };
  },
});

/** Up to 4 videos/ads the brand picked (Top content, Content library). Saved as cohort 'picked': never part of findings. */
async function runPicked(orgId: string, runId: string, r: Claimed, triggerRunId: string, fail: (s: "failed" | "blocked", m: string) => Promise<unknown>) {
  const data = await withOrg(orgId, async (tx) => {
    const videos = await tx`
      select v.id, v.external_id, v.author_handle, v.caption, coalesce(v.views, 0)::float8 as views, v.engagement_rate::float8 as engagement_rate
      from public.content_videos v
      where v.id = any(${r.picked_videos}::uuid[]) and coalesce(v.is_slideshow, false) = false
        and exists (select 1 from public.content_collection_items i where i.video_id = v.id and i.org_id = ${orgId})`;
    const ads = await tx`
      select a.id, a.external_id, a.brand_name, a.title, a.video_path, a.duration_s::float8 as duration_s
      from public.top_ads a
      where a.id = any(${r.picked_ads}::uuid[]) and a.video_path is not null
        and exists (select 1 from public.top_ad_items i where i.ad_id = a.id and i.org_id = ${orgId})`;
    const [{ apify }] = await tx`
      select coalesce(sum(cost_usd), 0)::float8 as apify from public.cost_ledger where provider = 'apify' and created_at >= date_trunc('month', now())`;
    return { videos, ads, apifyLeft: collectMonthlyCapUsd() - Number(apify) };
  });
  const total = data.videos.length + data.ads.length;
  if (!total) { await fail("blocked", "Those videos aren't available any more."); return { blocked: true }; }
  const aiLeft = monthlyCapUsd() - (await monthSpendUsd(orgId));
  if (aiLeft < EST_AI_PER_VIDEO * total || (data.videos.length && data.apifyLeft < EST_APIFY_PER_VIDEO * data.videos.length)) {
    await fail("blocked", "This month's AI or collection budget doesn't cover these breakdowns. Try fewer videos, or next month.");
    return { blocked: true };
  }
  await withOrg(orgId, (tx) => tx`update public.teardown_runs set planned = ${total}, basis = 'engagement' where id = ${runId}`);

  let done = 0, failed = 0, cost = 0;
  const progress = () => withOrg(orgId, (tx) => tx`update public.teardown_runs set done = ${done}, failed = ${failed}, cost_usd = ${cost} where id = ${runId}`);
  const insert = (o: { ref: string; tiktok: string | null; videoId: string | null; adId: string | null; creator: string | null; caption: string | null; views: number; er: number | null }) =>
    withOrg(orgId, (tx) => tx`
      insert into public.creative_teardowns (org_id, run_id, video_ref, tiktok_id, video_id, ad_id, creator, caption, views, gmv_usd, engagement_rate, cohort, version, model)
      values (${orgId}, ${runId}, ${o.ref}, ${o.tiktok}, ${o.videoId}, ${o.adId}, ${o.creator ? o.creator.slice(0, 100) : null}, ${o.caption ? o.caption.slice(0, 1000) : null},
              ${Math.round(o.views)}, 0, ${o.er}, 'picked', ${TEARDOWN_VERSION}, ${MODEL})
      returning id`).then(([row]) => row.id as string);
  const one = async (teardownId: string, label: string, work: (file: string, dir: string) => Promise<number>) => {
    const dir = await workDir();
    try {
      cost += await work(path.join(dir, "video.mp4"), dir);
      done++;
    } catch (err) {
      failed++;
      await withOrg(orgId, (tx) => tx`update public.creative_teardowns set status = 'failed', error = ${safe(err)}, completed_at = now() where id = ${teardownId}`);
      logger.warn("Picked teardown failed", { video: label, reason: safe(err) });
      if (err instanceof AiBudgetError) throw err;
    } finally {
      await cleanup(dir);
      await progress();
    }
  };

  const client = data.videos.length ? apifyClient() : null;
  let storeId: string | null = null;
  let datasetId: string | null = null;
  try {
    // Kept Top ads first: no download cost.
    for (const a of data.ads) {
      const id = await insert({ ref: `a${a.external_id}`, tiktok: null, videoId: null, adId: a.id as string, creator: (a.brand_name as string) ?? "TikTok ad", caption: a.title as string | null, views: 0, er: null });
      await one(id, `ad ${a.external_id}`, async (file, dir) => {
        await readAdVideo(a.video_path as string, file);
        return analyseFile({ orgId, teardownId: id, file, dir, seconds: (a.duration_s as number | null) ?? null, runId: triggerRunId,
          facts: { views: null, gmv: null, creator: `${(a.brand_name as string) ?? "Advertiser"} (a TikTok ad)`, caption: a.title as string | null } });
      });
    }
    if (client && data.videos.length) {
      const fetched = await fetchTikTokFiles(client, data.videos.map((v) => tiktokUrl(v.external_id as string, v.author_handle as string | null)),
        Math.min(data.apifyLeft, data.videos.length * EST_APIFY_PER_VIDEO + 0.05), orgId, triggerRunId)
        .catch((err) => { ({ storeId, datasetId } = (err as { cleanup?: { storeId: string | null; datasetId: string | null } }).cleanup ?? { storeId, datasetId }); throw err; });
      ({ storeId, datasetId } = fetched);
      cost += fetched.cost;
      for (const v of data.videos) {
        const tiktokId = v.external_id as string;
        const id = await insert({ ref: tiktokId, tiktok: tiktokId, videoId: v.id as string, adId: null, creator: v.author_handle as string | null,
          caption: v.caption as string | null, views: Number(v.views), er: (v.engagement_rate as number | null) ?? null });
        await one(id, tiktokId, async (file, dir) => {
          const seconds = await downloadFetched(fetched.byId.get(tiktokId), file);
          return analyseFile({ orgId, teardownId: id, file, dir, seconds, runId: triggerRunId,
            facts: { views: Number(v.views), gmv: null, creator: v.author_handle as string | null, caption: v.caption as string | null } });
        });
      }
    }
  } catch (err) {
    if (!(err instanceof AiBudgetError)) { await fail("failed", safe(err)); throw err; }
  } finally {
    if (client && storeId) await client.keyValueStore(storeId).delete().catch(() => logger.warn("Couldn't delete Apify video store"));
    if (client && datasetId) await client.dataset(datasetId).delete().catch(() => undefined);
  }
  await withOrg(orgId, (tx) => tx`
    update public.teardown_runs set status = 'completed', done = ${done}, failed = ${failed}, cost_usd = ${cost}, completed_at = now() where id = ${runId}`);
  return { done, failed, costUsd: cost };
}

/** Compares every recent teardown (best sellers vs weaker videos, by today's sales) and saves the findings. Picked breakdowns never count. */
async function finish(orgId: string, runId: string, videos: VideoSales[], done: number, failed: number, cost: number, competitorId: string | null = null) {
  await withOrg(orgId, async (tx) => {
    let findings;
    if (competitorId) {
      // Their best (this competitor) against the brand's own best-selling / most-engaging teardowns.
      const rows = (await tx`
        select distinct on (video_ref) video_ref, themes, competitor_id, cohort from public.creative_teardowns
        where status = 'completed' and version = ${TEARDOWN_VERSION} and created_at > now() - interval '90 days' and cohort <> 'picked'
          and (competitor_id = ${competitorId} or (competitor_id is null and cohort = 'top'))
        order by video_ref, created_at desc`) as unknown as (TeardownForCompare & { competitor_id: string | null })[];
      const theirs = rows.filter((r) => r.competitor_id === competitorId).map((r) => r.video_ref);
      const ours = rows.filter((r) => r.competitor_id === null).map((r) => r.video_ref);
      findings = compare(rows, competitorCohorts(theirs, ours)).slice(0, 60);
    } else {
      const rows = await tx`
        select distinct on (video_ref) video_ref, themes from public.creative_teardowns
        where status = 'completed' and version = ${TEARDOWN_VERSION} and competitor_id is null and cohort <> 'picked' and created_at > now() - interval '90 days'
        order by video_ref, created_at desc`;
      findings = compare(rows as unknown as TeardownForCompare[], cohorts(videos)).slice(0, 60);
    }
    await tx`
      update public.teardown_runs set status = 'completed', done = ${done}, failed = ${failed}, cost_usd = ${cost},
        findings = ${tx.json(findings as never)}, completed_at = now()
      where id = ${runId}`;
  });
}
