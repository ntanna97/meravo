// Kitchen-only media helpers: download a video to a temporary file, cut still frames with FFmpeg,
// save frames to the brand's private folder, and clean up. Videos are never kept.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const run = promisify(execFile);
export const FRAMES_BUCKET = "teardown-frames";
export const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A private temporary folder for one video. Always pair with cleanup(). */
export async function workDir() {
  return mkdtemp(path.join(tmpdir(), "teardown-"));
}
export async function cleanup(dir: string) {
  await rm(dir, { recursive: true, force: true });
}

/** Downloads with a size cap and a timeout. */
export async function download(url: string, dest: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(120_000) });
  if (!res.ok || !res.body) throw new Error(`Video download failed (${res.status})`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_VIDEO_BYTES) throw new Error("Video is too large to analyse");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_VIDEO_BYTES) throw new Error("Video is too large to analyse");
  if (buf.length < 10_000) throw new Error("Downloaded file is not a video");
  await writeFile(dest, buf);
  return (await stat(dest)).size;
}

/** One small JPEG per second requested (360px wide). Returns [{at, bytes}]. */
export async function cutFrames(videoPath: string, times: number[], dir: string) {
  const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
  const out: { at: number; bytes: Buffer }[] = [];
  for (const [i, at] of times.entries()) {
    const file = path.join(dir, `frame-${i}.jpg`);
    try {
      await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", at.toFixed(2), "-i", videoPath,
        "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "6", "-y", file], { timeout: 30_000 });
      out.push({ at, bytes: await readFile(file) });
    } catch {
      // A frame we can't cut is skipped; the written teardown still stands.
    }
  }
  return out;
}

let s3: S3Client | null = null;
export function storage() {
  const { SUPABASE_S3_ENDPOINT: endpoint, SUPABASE_S3_REGION: region, SUPABASE_S3_ACCESS_KEY_ID: accessKeyId, SUPABASE_S3_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!endpoint || !region || !accessKeyId || !secretAccessKey) throw new Error("Frame storage keys are not set in the kitchen");
  s3 ??= new S3Client({ endpoint, region, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } });
  return s3;
}

/** Frames live at teardown-frames/<brand id>/<teardown id>/<n>.jpg; the brand folder is what the
 *  storage rules check, so the path is built here from ids, never from outside input. */
export function framePath(orgId: string, teardownId: string, n: number) {
  if (!UUID.test(orgId) || !UUID.test(teardownId) || !Number.isInteger(n) || n < 0 || n > 50) throw new Error("Bad frame path");
  return `${orgId.toLowerCase()}/${teardownId.toLowerCase()}/${n}.jpg`;
}

export async function saveFrame(orgId: string, teardownId: string, n: number, bytes: Buffer) {
  const key = framePath(orgId, teardownId, n);
  await storage().send(new PutObjectCommand({ Bucket: FRAMES_BUCKET, Key: key, Body: bytes, ContentType: "image/jpeg", CacheControl: "private, max-age=3600" }));
  return key;
}

/** Removes one teardown's frames (used when a video is broken down again). */
export async function deleteFrames(orgId: string, teardownId: string) {
  const prefix = framePath(orgId, teardownId, 0).replace(/0\.jpg$/, "");
  const list = await storage().send(new ListObjectsV2Command({ Bucket: FRAMES_BUCKET, Prefix: prefix }));
  const keys = (list.Contents ?? []).map((o) => ({ Key: o.Key! }));
  if (keys.length) await storage().send(new DeleteObjectsCommand({ Bucket: FRAMES_BUCKET, Delete: { Objects: keys } }));
}
