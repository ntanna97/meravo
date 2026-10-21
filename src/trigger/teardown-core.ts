// Shared kitchen steps for every breakdown (automatic, competitor and picked). Not a task itself.
import { wait } from "@trigger.dev/sdk";
import type { ApifyClient } from "apify-client";
import { withOrg } from "../../lib/db/worker";
import { callVideoStructured } from "../../lib/ai/video";
import { APIFY_ACTOR } from "../../lib/content/apify";
import { cleanTeardown, frameTimes, TEARDOWN_PROMPT, TEARDOWN_SYSTEM, TeardownSchema, THEME_KEYS } from "../../lib/teardown/schema";
import { cutFrames, saveFrame } from "../../lib/teardown/media";

export const MODEL = "gemini-3.8-flash";
export const EST_AI_PER_VIDEO = 0.08; // ~60s video at 2 frames a second, with room to spare
export const EST_APIFY_PER_VIDEO = 0.03;
export const MAX_SECONDS = 180;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);

export const safe = (err: unknown) => (err instanceof Error ? err.message : "Unknown error").replace(/https?:\/\/\S+/g, "[link]").slice(0, 300);

/** One Apify run fetches every listed TikTok video file (no covers, avatars or comments). Caller deletes the store + dataset. */
export async function fetchTikTokFiles(client: ApifyClient, urls: string[], ceilingUsd: number, orgId: string, runId: string) {
  const started = await client.actor(APIFY_ACTOR).start({
    postURLs: urls, resultsPerPage: 1, shouldDownloadVideos: true, shouldDownloadCovers: false,
    shouldDownloadAvatars: false, shouldDownloadMusicCovers: false, shouldDownloadSlideshowImages: false,
    downloadSubtitlesOptions: "NEVER_DOWNLOAD_SUBTITLES",
  }, { maxTotalChargeUsd: ceilingUsd, memory: 1024 });
  let run = started;
  for (let i = 0; i < 60 && !TERMINAL.has(run.status); i++) {
    await wait.for({ seconds: 15 });
    run = (await client.run(started.id).get()) ?? run;
  }
  const out = { storeId: run.defaultKeyValueStoreId as string | null, datasetId: run.defaultDatasetId as string | null, cost: 0, byId: new Map<string, Record<string, unknown>>() };
  if (run.status !== "SUCCEEDED") throw Object.assign(new Error(`Video fetch ended with status ${run.status}`), { cleanup: out });
  out.cost = Number((run.usageTotalUsd ?? urls.length * EST_APIFY_PER_VIDEO).toFixed(6));
  await withOrg(orgId, (tx) => tx`
    insert into public.cost_ledger (org_id, feature, provider, model, input_tokens, output_tokens, cost_usd, run_id)
    values (${orgId}, 'creative_teardown', 'apify', ${APIFY_ACTOR}, 0, 0, ${out.cost}, ${runId})`);
  const { items } = await client.dataset(run.defaultDatasetId).listItems({ limit: 100, clean: true });
  for (const it of items as Record<string, unknown>[]) out.byId.set(String(it.id ?? ""), it);
  return out;
}

/** Gemini → safety check → still frames → saved, for a video file already in the temporary folder. Returns the AI cost. */
export async function analyseFile(o: {
  orgId: string; teardownId: string; file: string; dir: string; seconds: number | null; runId: string;
  facts: { views: number | null; gmv: number | null; creator: string | null; caption: string | null };
}): Promise<number> {
  const ai = await callVideoStructured({
    orgId: o.orgId, feature: "creative_teardown", model: MODEL, system: TEARDOWN_SYSTEM, prompt: TEARDOWN_PROMPT(o.facts),
    videoPath: o.file, mimeType: "video/mp4", fps: o.seconds && o.seconds <= 90 ? 2 : 1, schema: TeardownSchema, runId: o.runId,
  });
  const { teardown: t, dropped } = cleanTeardown(ai.data);
  const frames = await cutFrames(o.file, frameTimes(t), o.dir);
  const saved: { n: number; at: number; path: string }[] = [];
  for (const [n, f] of frames.entries()) saved.push({ n, at: f.at, path: await saveFrame(o.orgId, o.teardownId, n, f.bytes) });
  const themes = Object.fromEntries(THEME_KEYS.map((k) => [k, t[k]]));
  await withOrg(o.orgId, async (tx) => {
    for (const f of saved) {
      await tx`insert into public.teardown_frames (org_id, teardown_id, n, at_s, storage_path) values (${o.orgId}, ${o.teardownId}, ${f.n}, ${f.at}, ${f.path})`;
    }
    await tx`
      update public.creative_teardowns set status = 'completed', duration_s = ${t.duration_s}, language = ${t.language},
        transcript = ${t.transcript.slice(0, 8000)}, beats = ${tx.json(t.beats as never)}, themes = ${tx.json(themes as never)},
        summary = ${t.summary}, copy_this = ${tx.json(t.copy_this)}, dropped = ${tx.json(dropped)}, cost_usd = ${ai.costUsd}, completed_at = now()
      where id = ${o.teardownId}`;
  });
  return ai.costUsd;
}
