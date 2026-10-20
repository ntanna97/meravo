import path from "node:path";
import { logger, task, wait } from "@trigger.dev/sdk";
import { ApifyClient } from "apify-client";
import { withOrg } from "../../lib/db/worker";
import { AiBudgetError, isDemoOrg, monthSpendUsd } from "../../lib/ai";
import { callVideoStructured } from "../../lib/ai/video";
import { monthlyCapUsd } from "../../lib/ai/pricing";
import { APIFY_ACTOR, collectMonthlyCapUsd } from "../../lib/content/apify";
import { cleanTeardown, frameTimes, TEARDOWN_PROMPT, TEARDOWN_SYSTEM, TEARDOWN_VERSION, TeardownSchema, THEME_KEYS } from "../../lib/teardown/schema";
import { chooseBasis, cohorts, compare, competitorCohorts, libraryAsVideos, pickVideos, SELECT, tiktokUrl, type Basis, type LibraryVideo, type TeardownForCompare, type VideoSales } from "../../lib/teardown/compare";
import { cleanup, cutFrames, download, saveFrame, workDir } from "../../lib/teardown/media";

type Payload = { teardownRunId: string; orgId: string };
const MODEL = "gemini-3.8-flash";
const EST_AI_PER_VIDEO = 0.08; // ~60s video at 2 frames a second, with room to spare
const EST_APIFY_PER_VIDEO = 0.03;
const MAX_SECONDS = 180;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

const safe = (err: unknown) => (err instanceof Error ? err.message : "Unknown error").replace(/https?:\/\/\S+/g, "[link]").slice(0, 300);

// Breaks down a brand's best-selling and weaker TikTok Shop videos, second by second.
// Videos are downloaded (Apify), analysed (Gemini), cut into a few still frames (FFmpeg) and then
// deleted: from the kitchen's temporary folder, from Apify's storage and from Google. Only the
// written teardown and the frames are kept, privately, for this brand (Neil, 2026-10-20).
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

    // 1. Claim the job, and choose the videos.
    const claimed = await withOrg(orgId, async (tx) => {
      const [r] = await tx`select id, status, competitor_id from public.teardown_runs where id = ${teardownRunId} for update`;
      if (!r || r.status !== "pending") return null;
      await tx`update public.teardown_runs set status = 'running', run_id = ${ctx.run.id} where id = ${teardownRunId}`;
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
          and c.competitor_id is not distinct from ${r.competitor_id ?? null}::uuid`) as unknown as LibraryVideo[];
      const competitor = r.competitor_id
        ? ((await tx`select id, name, handle from public.brand_competitors where id = ${r.competitor_id}`)[0] as { id: string; name: string; handle: string } | undefined) ?? null
        : null;
      const recent = await tx`
        select distinct video_ref from public.creative_teardowns
        where status = 'completed' and version = ${TEARDOWN_VERSION} and created_at > now() - make_interval(days => ${SELECT.refreshDays})`;
      const [{ apify }] = await tx`
        select coalesce(sum(cost_usd), 0)::float8 as apify from public.cost_ledger
        where provider = 'apify' and created_at >= date_trunc('month', now())`;
      return { competitor, videos, library, recent: new Set(recent.map((x) => x.video_ref as string)), apifySpent: Number(apify) };
    });
    if (!claimed) return { skipped: "already handled" };
    if (await isDemoOrg(orgId)) { await fail("blocked", "Teardowns are switched off for the demo brand."); return { blocked: true }; }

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
    const client = (() => {
      if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
      return new ApifyClient({ token: process.env.APIFY_TOKEN });
    })();
    let storeId: string | null = null;
    let datasetId: string | null = null;

    try {
      // 2. One Apify run fetches every chosen video file (no covers, avatars or comments).
      const urls = picks.map((p) => tiktokUrl(p.tiktok_id!, p.creator));
      const started = await client.actor(APIFY_ACTOR).start({
        postURLs: urls, resultsPerPage: 1, shouldDownloadVideos: true, shouldDownloadCovers: false,
        shouldDownloadAvatars: false, shouldDownloadMusicCovers: false, shouldDownloadSlideshowImages: false,
        downloadSubtitlesOptions: "NEVER_DOWNLOAD_SUBTITLES",
      }, { maxTotalChargeUsd: Math.min(apifyLeft, picks.length * EST_APIFY_PER_VIDEO + 0.05), memory: 1024 });
      let apifyRun = started;
      for (let i = 0; i < 60 && !TERMINAL.has(apifyRun.status); i++) {
        await wait.for({ seconds: 15 });
        apifyRun = (await client.run(started.id).get()) ?? apifyRun;
      }
      storeId = apifyRun.defaultKeyValueStoreId;
      datasetId = apifyRun.defaultDatasetId;
      if (apifyRun.status !== "SUCCEEDED") throw new Error(`Video fetch ended with status ${apifyRun.status}`);
      const apifyCost = Number((apifyRun.usageTotalUsd ?? picks.length * EST_APIFY_PER_VIDEO).toFixed(6));
      cost += apifyCost;
      await withOrg(orgId, (tx) => tx`
        insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, run_id)
        values (${orgId}, 'creative_teardown', 'apify', ${APIFY_ACTOR}, 0, 0, ${apifyCost}, ${ctx.run.id})`);
      const { items } = await client.dataset(apifyRun.defaultDatasetId).listItems({ limit: 100, clean: true });
      const byId = new Map(items.map((it) => [String((it as Record<string, unknown>).id ?? ""), it as Record<string, unknown>]));

      // 3. One video at a time: download → Gemini → frames → save → delete the file.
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
          const item = byId.get(p.tiktok_id!);
          const media = item && Array.isArray(item.mediaUrls) ? String(item.mediaUrls[0] ?? "") : "";
          if (!media) throw new Error("TikTok didn't return this video (it may be private, deleted or region-locked).");
          const seconds = Number((item!.videoMeta as Record<string, unknown> | undefined)?.duration ?? 0);
          if (seconds > MAX_SECONDS) throw new Error(`Video is ${Math.round(seconds)}s long; teardowns cover videos up to ${MAX_SECONDS}s.`);
          const file = path.join(dir, "video.mp4");
          const host = new URL(media).hostname;
          await download(media, file, host.endsWith("apify.com") ? { Authorization: `Bearer ${process.env.APIFY_TOKEN}` } : {});

          const ai = await callVideoStructured({
            orgId, feature: "creative_teardown", model: MODEL, system: TEARDOWN_SYSTEM,
            prompt: TEARDOWN_PROMPT({ views: p.views, gmv: basis === "sales" ? p.gmv_usd : null, creator: p.creator, caption: p.caption }),
            videoPath: file, mimeType: "video/mp4", fps: seconds && seconds <= 90 ? 2 : 1, schema: TeardownSchema, runId: ctx.run.id,
          });
          cost += ai.costUsd;
          const { teardown: t, dropped } = cleanTeardown(ai.data);
          const frames = await cutFrames(file, frameTimes(t), dir);
          const saved: { n: number; at: number; path: string }[] = [];
          for (const [n, f] of frames.entries()) saved.push({ n, at: f.at, path: await saveFrame(orgId, teardownId, n, f.bytes) });

          const themes = Object.fromEntries(THEME_KEYS.map((k) => [k, t[k]]));
          await withOrg(orgId, async (tx) => {
            for (const f of saved) {
              await tx`insert into public.teardown_frames (org_id, teardown_id, n, at_s, storage_path) values (${orgId}, ${teardownId}, ${f.n}, ${f.at}, ${f.path})`;
            }
            await tx`
              update public.creative_teardowns set status = 'completed', duration_s = ${t.duration_s}, language = ${t.language},
                transcript = ${t.transcript.slice(0, 8000)}, beats = ${tx.json(t.beats as never)}, themes = ${tx.json(themes as never)},
                summary = ${t.summary}, copy_this = ${tx.json(t.copy_this)}, dropped = ${tx.json(dropped)}, cost_usd = ${ai.costUsd}, completed_at = now()
              where id = ${teardownId}`;
          });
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

/** Compares every recent teardown (best sellers vs weaker videos, by today's sales) and saves the findings. */
async function finish(orgId: string, runId: string, videos: VideoSales[], done: number, failed: number, cost: number, competitorId: string | null = null) {
  await withOrg(orgId, async (tx) => {
    let findings;
    if (competitorId) {
      // Their best (this competitor) against the brand's own best-selling / most-engaging teardowns.
      const rows = (await tx`
        select distinct on (video_ref) video_ref, themes, competitor_id, cohort from public.creative_teardowns
        where status = 'completed' and version = ${TEARDOWN_VERSION} and created_at > now() - interval '90 days'
          and (competitor_id = ${competitorId} or (competitor_id is null and cohort = 'top'))
        order by video_ref, created_at desc`) as unknown as (TeardownForCompare & { competitor_id: string | null })[];
      const theirs = rows.filter((r) => r.competitor_id === competitorId).map((r) => r.video_ref);
      const ours = rows.filter((r) => r.competitor_id === null).map((r) => r.video_ref);
      findings = compare(rows, competitorCohorts(theirs, ours)).slice(0, 60);
    } else {
      const rows = await tx`
        select distinct on (video_ref) video_ref, themes from public.creative_teardowns
        where status = 'completed' and version = ${TEARDOWN_VERSION} and competitor_id is null and created_at > now() - interval '90 days'
        order by video_ref, created_at desc`;
      findings = compare(rows as unknown as TeardownForCompare[], cohorts(videos)).slice(0, 60);
    }
    await tx`
      update public.teardown_runs set status = 'completed', done = ${done}, failed = ${failed}, cost_usd = ${cost},
        findings = ${tx.json(findings as never)}, completed_at = now()
      where id = ${runId}`;
  });
}
