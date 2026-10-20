import { logger, task, wait } from "@trigger.dev/sdk";
import { tagVideos } from "./tag-videos";
import { ApifyClient } from "apify-client";
import { withOrg } from "../../lib/db/worker";
import { isDemoOrg } from "../../lib/ai";
import {
  APIFY_ACTOR,
  buildActorInput,
  collectMonthlyCapUsd,
  estimateCostUsd,
  mapApifyItem,
  topComments,
  vttToText,
  type CollectionParams,
  type VideoRow,
} from "../../lib/content/apify";

type Payload = { collectionId: string; orgId: string };
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

function apify() {
  if (!process.env.APIFY_TOKEN) throw new Error("APIFY_TOKEN is not set in the kitchen");
  return new ApifyClient({ token: process.env.APIFY_TOKEN });
}

/** Fetch text with the Apify token when the link points at Apify storage. */
async function fetchText(url: string): Promise<string | null> {
  try {
    const u = new URL(url);
    const headers: Record<string, string> = {};
    if (u.hostname.endsWith("apify.com")) headers.Authorization = `Bearer ${process.env.APIFY_TOKEN}`;
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(15000) });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

async function inBatches<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

// Collects public TikTok videos for a brand's search via Apify (DELIBERATE EXCEPTION to the PRD's
// no-scraping non-goal, chosen by Neil 2026-10-19). Text only: metadata, subtitles, comments.
export const collectContent = task({
  id: "collect-content",
  maxDuration: 1800,
  concurrency: { perKey: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ collectionId, orgId }: Payload, { ctx }) => {
    // 1. Claim the job + budget check.
    const claimed = await withOrg(orgId, async (tx) => {
      const [c] = await tx`
        select id, status, query_type, terms, per_term, sort, date_range, depth
        from public.content_collections where id = ${collectionId} for update`;
      if (!c) throw new Error("Collection not found for this brand");
      if (c.status !== "pending") return null;
      const [{ spent }] = await tx`
        select coalesce(sum(cost_usd), 0)::float8 as spent from public.cost_ledger
        where provider = 'apify' and created_at >= date_trunc('month', now())`;
      await tx`update public.content_collections set status = 'running', run_id = ${ctx.run.id} where id = ${collectionId}`;
      return { params: c as unknown as CollectionParams, spent: Number(spent) };
    });
    if (!claimed) return { skipped: "already handled" };

    const { params, spent } = claimed;
    const cap = collectMonthlyCapUsd();
    const estimate = estimateCostUsd(params);
    const remaining = Number((cap - spent).toFixed(4));
    const fail = async (status: "failed" | "blocked", message: string) =>
      withOrg(orgId, (tx) => tx`
        update public.content_collections set status = ${status}, error = ${message.slice(0, 500)}, completed_at = now()
        where id = ${collectionId}`).catch(() => undefined);

    if (await isDemoOrg(orgId)) {
      await fail("blocked", "Data collection is switched off for the demo brand.");
      return { blocked: true };
    }
    if (estimate > remaining) {
      await fail("blocked", `This would cost about $${estimate.toFixed(2)}, but only $${Math.max(remaining, 0).toFixed(2)} of this month's $${cap.toFixed(2)} collection budget is left. Try fewer terms or videos.`);
      return { blocked: true };
    }

    try {
      // 2. Start Apify with a hard spending ceiling, then wait (checkpointed, no compute billed while waiting).
      const client = apify();
      const started = await client.actor(APIFY_ACTOR).start(buildActorInput(params), {
        maxTotalChargeUsd: Math.min(remaining, Math.max(estimate * 1.5, 0.05)),
        memory: 1024,
      });
      await withOrg(orgId, (tx) => tx`update public.content_collections set apify_run_id = ${started.id} where id = ${collectionId}`);

      let run = started;
      for (let i = 0; i < 80 && !TERMINAL.has(run.status); i++) {
        await wait.for({ seconds: 20 });
        run = (await client.run(started.id).get()) ?? run;
      }
      if (run.status !== "SUCCEEDED") throw new Error(`Apify run ended with status ${run.status}`);

      // 3. Read results.
      const items: Record<string, unknown>[] = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await client.dataset(run.defaultDatasetId).listItems({ offset, limit: 1000, clean: true });
        items.push(...(page.items as Record<string, unknown>[]));
        if (page.items.length < 1000) break;
      }
      const rows = items.map(mapApifyItem).filter((r): r is VideoRow => r !== null);
      logger.log("Apify results", { items: items.length, usable: rows.length });

      // 4. Spoken scripts (subtitles) and, in deep mode, top comments. Text only.
      const transcripts = new Map<string, string>();
      await inBatches(rows.filter((r) => r.subtitle_url), 8, async (r) => {
        const vtt = await fetchText(r.subtitle_url!);
        const text = vtt ? vttToText(vtt) : "";
        if (text) transcripts.set(r.external_id, text);
      });
      const comments = new Map<string, { text: string; likes: number }[]>();
      if (params.depth === "deep") {
        await inBatches(items.filter((i) => typeof i.commentsDatasetUrl === "string"), 6, async (i) => {
          const body = await fetchText(String(i.commentsDatasetUrl));
          try {
            const list = body ? (JSON.parse(body) as Record<string, unknown>[]) : [];
            comments.set(String(i.id), topComments(list));
          } catch { /* skip unreadable */ }
        });
      }

      // 5. Real cost from Apify (fall back to the estimate if Apify doesn't report it).
      const final = (await client.run(started.id).get()) ?? run;
      const cost = Number((final.usageTotalUsd ?? estimate).toFixed(6));

      // 6. Save: upsert into the shared library, link to this brand's collection, write the receipt.
      const result = await withOrg(orgId, async (tx) => {
        let added = 0;
        let rank = 0;
        for (const r of rows) {
          rank++;
          const transcript = transcripts.get(r.external_id) ?? null;
          const top = comments.get(r.external_id) ?? [];
          const [v] = await tx`
            insert into public.content_videos (
              external_id, url, caption, language, posted_at, duration_s, is_ad, is_sponsored, is_slideshow,
              has_shop_product, location, hashtags, mentions, effects, author_handle, author_name, author_verified,
              author_followers, author_total_likes, author_video_count, author_is_seller, author_bio, music_name,
              music_author, music_original, views, likes, comments, shares, saves, transcript, transcript_source,
              top_comments, cover_url, raw)
            values (
              ${r.external_id}, ${r.url}, ${r.caption}, ${r.language}, ${r.posted_at}, ${r.duration_s}, ${r.is_ad},
              ${r.is_sponsored}, ${r.is_slideshow}, ${r.has_shop_product}, ${r.location}, ${r.hashtags}, ${r.mentions},
              ${r.effects}, ${r.author_handle}, ${r.author_name}, ${r.author_verified}, ${r.author_followers},
              ${r.author_total_likes}, ${r.author_video_count}, ${r.author_is_seller}, ${r.author_bio}, ${r.music_name},
              ${r.music_author}, ${r.music_original}, ${r.views}, ${r.likes}, ${r.comments}, ${r.shares}, ${r.saves},
              ${transcript}, ${transcript ? "subtitles" : null}, ${tx.json(top)}, ${r.cover_url}, ${tx.json(r.raw as never)})
            on conflict (platform, external_id) do update set
              caption = excluded.caption, views = excluded.views, likes = excluded.likes,
              comments = excluded.comments, shares = excluded.shares, saves = excluded.saves,
              author_followers = excluded.author_followers, author_total_likes = excluded.author_total_likes,
              has_shop_product = excluded.has_shop_product, cover_url = excluded.cover_url, raw = excluded.raw,
              transcript = coalesce(excluded.transcript, content_videos.transcript),
              transcript_source = coalesce(excluded.transcript_source, content_videos.transcript_source),
              top_comments = case when jsonb_array_length(excluded.top_comments) > 0
                                  then excluded.top_comments else content_videos.top_comments end,
              last_refreshed_at = now()
            returning id, (xmax = 0) as inserted`;
          if (v.inserted) added++;
          await tx`
            insert into public.content_collection_items (org_id, collection_id, video_id, matched_term, rank)
            values (${orgId}, ${collectionId}, ${v.id}, ${r.matched_term}, ${rank})
            on conflict do nothing`;
        }
        await tx`
          insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, run_id)
          values (${orgId}, 'content_collection', 'apify', ${APIFY_ACTOR}, 0, 0, ${cost}, ${ctx.run.id})`;
        await tx`
          update public.content_collections
          set status = 'completed', found_count = ${rows.length}, new_count = ${added}, cost_usd = ${cost}, completed_at = now()
          where id = ${collectionId}`;
        return { found: rows.length, added, transcripts: transcripts.size, cost };
      });
      logger.log("Collection saved", result);

      // Queue AI labels for this collection (separate job; its own budget check and receipts).
      if (result.found > 0) {
        const [tr] = await withOrg(orgId, (tx) => tx`
          insert into public.content_tag_runs (org_id, collection_id) values (${orgId}, ${collectionId}) returning id`);
        await tagVideos.trigger(
          { tagRunId: tr.id as string, orgId },
          { concurrencyKey: orgId, idempotencyKey: `tag-${tr.id}`, tags: [`org_${orgId}`] },
        );
      }
      return result;
    } catch (err) {
      await fail("failed", err instanceof Error ? err.message : "Unknown error");
      throw err;
    }
  },
});

// Free health check for the Apify token. /status shows its latest result.
export const apifyCheck = task({
  id: "apify-check",
  maxDuration: 60,
  retry: { maxAttempts: 1 },
  run: async () => {
    const me = await apify().user("me").get();
    if (!me) throw new Error("Apify token rejected");
    return { message: "Apify token works.", account: me.username };
  },
});
