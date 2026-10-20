import path from "node:path";
import { logger, task, wait } from "@trigger.dev/sdk";
import { ApifyClient } from "apify-client";
import { withOrg } from "../../lib/db/worker";
import { isDemoOrg, monthSpendUsd } from "../../lib/ai";
import { callVideoStructured } from "../../lib/ai/video";
import { monthlyCapUsd } from "../../lib/ai/pricing";
import { APIFY_ACTOR, collectMonthlyCapUsd } from "../../lib/content/apify";
import type { ClaimIn } from "../../lib/content/hypotheses";
import { CHECK_VERSION, checkPost, POST_CHECK_PROMPT, POST_CHECK_SYSTEM, PostCheckSchema } from "../../lib/creators/compliance";
import { cleanup, download, workDir } from "../../lib/teardown/media";

type Payload = { checkId: string; orgId: string };
const MODEL = "gemini-3.8-flash";
const EST_AI = 0.08;
const EST_APIFY = 0.03;
const MAX_SECONDS = 300;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
const safe = (err: unknown) => (err instanceof Error ? err.message : "Unknown error").replace(/https?:\/\/\S+/g, "[link]").slice(0, 300);

// Checks one posted creator video. The file is fetched (Apify), transcribed (Gemini) and deleted:
// from the kitchen's temporary folder, from Apify's storage and from Google. Nothing visual is kept.
// The verdict comes from plain code (lib/creators/compliance.ts), not from the AI.
export const checkPostTask = task({
  id: "check-post",
  maxDuration: 900,
  machine: "small-1x",
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ checkId, orgId }: Payload, { ctx }) => {
    const finish = (status: "failed" | "blocked", message: string) =>
      withOrg(orgId, (tx) => tx`update public.post_checks set status = ${status}, error = ${message.slice(0, 500)}, completed_at = now() where id = ${checkId}`)
        .catch(() => undefined);

    const job = await withOrg(orgId, async (tx) => {
      const [c] = await tx`select id, status, post_id from public.post_checks where id = ${checkId} for update`;
      if (!c || c.status !== "pending") return null;
      await tx`update public.post_checks set status = 'running', run_id = ${ctx.run.id}, model = ${MODEL}, version = ${CHECK_VERSION} where id = ${checkId}`;
      const [p] = await tx`
        select p.id, p.url, p.tiktok_id, p.product_id, bc.handle, pr.name as product, o.name as brand
        from public.creator_posts p
        join public.brand_creators bc on bc.id = p.creator_id
        join public.products pr on pr.id = p.product_id
        join public.organizations o on o.id = p.org_id
        where p.id = ${c.post_id}`;
      const claims = (await tx`select id, claim_text, status, source_type from public.product_claims where product_id = ${p.product_id}`) as unknown as Omit<ClaimIn, "has_source">[];
      const [bp] = await tx`select banned_phrases from public.brand_profiles where org_id = ${orgId}`;
      const [{ apify }] = await tx`
        select coalesce(sum(cost_usd), 0)::float8 as apify from public.cost_ledger
        where provider = 'apify' and created_at >= date_trunc('month', now())`;
      return {
        post: p as { id: string; url: string; tiktok_id: string | null; handle: string; product: string; brand: string },
        claims: claims.map((x) => ({ ...x, has_source: true })) as ClaimIn[],
        banned: ((bp?.banned_phrases ?? []) as string[]),
        apifySpent: Number(apify),
      };
    });
    if (!job) return { skipped: "already handled" };
    if (await isDemoOrg(orgId)) { await finish("blocked", "Post checks are switched off for the demo brand."); return { blocked: true }; }
    const aiLeft = monthlyCapUsd() - (await monthSpendUsd(orgId));
    const apifyLeft = collectMonthlyCapUsd() - job.apifySpent;
    if (aiLeft < EST_AI || apifyLeft < EST_APIFY) {
      await finish("blocked", "This month's AI or collection budget is used up. Checks start again next month, or raise the budget.");
      return { blocked: true };
    }

    if (!process.env.APIFY_TOKEN) { await finish("failed", "The kitchen can't fetch videos yet (APIFY_TOKEN missing)."); return { failed: true }; }
    const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
    let storeId: string | null = null, datasetId: string | null = null;
    const dir = await workDir();
    let cost = 0;
    try {
      const started = await client.actor(APIFY_ACTOR).start({
        postURLs: [job.post.url], resultsPerPage: 1, shouldDownloadVideos: true, shouldDownloadCovers: false,
        shouldDownloadAvatars: false, shouldDownloadMusicCovers: false, shouldDownloadSlideshowImages: false,
        downloadSubtitlesOptions: "NEVER_DOWNLOAD_SUBTITLES",
      }, { maxTotalChargeUsd: Math.min(apifyLeft, EST_APIFY + 0.05), memory: 1024 });
      let run = started;
      for (let i = 0; i < 40 && !TERMINAL.has(run.status); i++) {
        await wait.for({ seconds: 10 });
        run = (await client.run(started.id).get()) ?? run;
      }
      storeId = run.defaultKeyValueStoreId;
      datasetId = run.defaultDatasetId;
      if (run.status !== "SUCCEEDED") throw new Error(`Video fetch ended with status ${run.status}`);
      const apifyCost = Number((run.usageTotalUsd ?? EST_APIFY).toFixed(6));
      cost += apifyCost;
      await withOrg(orgId, (tx) => tx`
        insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, run_id)
        values (${orgId}, 'post_check', 'apify', ${APIFY_ACTOR}, 0, 0, ${apifyCost}, ${ctx.run.id})`);

      const { items } = await client.dataset(run.defaultDatasetId).listItems({ limit: 5, clean: true });
      const item = items[0] as Record<string, unknown> | undefined;
      if (!item) throw new Error("TikTok didn't return this video (it may be private, deleted or region-locked).");
      const tiktokId = String(item.id ?? "");
      const author = item.authorMeta as Record<string, unknown> | undefined;
      const postedBy = typeof author?.name === "string" ? author.name.slice(0, 100) : null;
      const caption = typeof item.text === "string" ? item.text.slice(0, 5000) : null;
      // The scraper's ad flags aren't always reliable: a "yes" counts, a "no" is treated as unknown.
      const platformLabel = item.isAd === true || item.isSponsored === true ? true : null;
      if (/^\d{8,25}$/.test(tiktokId) && !job.post.tiktok_id)
        await withOrg(orgId, (tx) => tx`update public.creator_posts set tiktok_id = ${tiktokId} where id = ${job.post.id}`);

      const media = Array.isArray(item.mediaUrls) ? String(item.mediaUrls[0] ?? "") : "";
      if (!media) throw new Error("TikTok didn't return the video file (it may be a photo post, private or region-locked).");
      const seconds = Number((item.videoMeta as Record<string, unknown> | undefined)?.duration ?? 0);
      if (seconds > MAX_SECONDS) throw new Error(`Video is ${Math.round(seconds)}s long; checks cover videos up to ${MAX_SECONDS / 60} minutes.`);
      const file = path.join(dir, "video.mp4");
      await download(media, file, new URL(media).hostname.endsWith("apify.com") ? { Authorization: `Bearer ${process.env.APIFY_TOKEN}` } : {});

      const ai = await callVideoStructured({
        orgId, feature: "post_check", model: MODEL, system: POST_CHECK_SYSTEM,
        prompt: POST_CHECK_PROMPT({ creator: postedBy, caption, product: job.post.product, brand: job.post.brand }),
        videoPath: file, mimeType: "video/mp4", fps: 1, schema: PostCheckSchema, runId: ctx.run.id,
      });
      cost += ai.costUsd;
      const result = checkPost({ caption, ai: ai.data, platformLabel, postedBy, expectedHandle: job.post.handle, banned: job.banned, claims: job.claims });

      await withOrg(orgId, (tx) => tx`
        update public.post_checks set status = 'completed', verdict = ${result.verdict}, findings = ${tx.json(result.findings as never)},
          disclosure = ${tx.json(result.disclosure as never)},
          transcript = ${tx.json({ spoken: ai.data.transcript, screen: ai.data.on_screen_text, claims: ai.data.claims, language: ai.data.language } as never)},
          summary = ${ai.data.summary.slice(0, 1000)}, caption = ${caption}, posted_by = ${postedBy}, platform_label = ${platformLabel},
          duration_s = ${ai.data.duration_s || seconds || null}, cost_usd = ${cost}, completed_at = now()
        where id = ${checkId}`);
      logger.log("Post checked", { verdict: result.verdict, findings: result.findings.length, cost });
      return { verdict: result.verdict, costUsd: cost };
    } catch (err) {
      await withOrg(orgId, (tx) => tx`update public.post_checks set status = 'failed', error = ${safe(err)}, cost_usd = ${cost}, completed_at = now() where id = ${checkId}`)
        .catch(() => undefined);
      logger.warn("Post check failed", { reason: safe(err) });
      return { failed: true };
    } finally {
      await cleanup(dir); // the video file never outlives this run
      if (storeId) await client.keyValueStore(storeId).delete().catch(() => logger.warn("Couldn't delete Apify video store"));
      if (datasetId) await client.dataset(datasetId).delete().catch(() => undefined);
    }
  },
});
