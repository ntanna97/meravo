// Kitchen-only: keeps Creative Center ad videos + covers privately at top-ad-videos/<ad id>.mp4|.jpg
// (shared across brands, deleted after KEEP_DAYS). Paths are built from our own ids only.
import { DeleteObjectsCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { storage } from "../teardown/media";
import { MAX_AD_VIDEO_BYTES } from "./discover";

export const AD_BUCKET = "top-ad-videos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function adPath(adId: string, kind: "mp4" | "jpg") {
  if (!UUID.test(adId)) throw new Error("Bad ad path");
  return `${adId}.${kind}`;
}

/** Downloads with a size cap and a timeout; returns null if it isn't a usable file. */
export async function fetchFile(url: string, maxBytes: number, minBytes: number): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(90_000) });
    if (!res.ok) return null;
    if (Number(res.headers.get("content-length") ?? 0) > maxBytes) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length >= minBytes && buf.length <= maxBytes ? buf : null;
  } catch {
    return null;
  }
}

/** Saves the ad's video (and cover when available). Returns the stored paths. */
export async function keepAd(adId: string, videoUrl: string, coverUrl: string | null) {
  const video = await fetchFile(videoUrl, MAX_AD_VIDEO_BYTES, 10_000);
  if (!video) return null;
  const s3 = storage();
  const videoPath = adPath(adId, "mp4");
  await s3.send(new PutObjectCommand({ Bucket: AD_BUCKET, Key: videoPath, Body: video, ContentType: "video/mp4", CacheControl: "private, max-age=3600" }));
  let coverPath: string | null = null;
  const cover = coverUrl ? await fetchFile(coverUrl, 2 * 1024 * 1024, 1_000) : null;
  if (cover) {
    coverPath = adPath(adId, "jpg");
    await s3.send(new PutObjectCommand({ Bucket: AD_BUCKET, Key: coverPath, Body: cover, ContentType: "image/jpeg", CacheControl: "private, max-age=3600" }));
  }
  return { videoPath, coverPath };
}

export async function forgetAdFiles(paths: string[]) {
  const keys = paths.filter((p) => /^[0-9a-f\-]{36}\.(mp4|jpg)$/.test(p)).map((Key) => ({ Key }));
  for (let i = 0; i < keys.length; i += 500)
    await storage().send(new DeleteObjectsCommand({ Bucket: AD_BUCKET, Delete: { Objects: keys.slice(i, i + 500) } }));
}

/** Copies a kept ad video into the kitchen's temporary folder (for a breakdown). */
export async function readAdVideo(videoPath: string, dest: string) {
  if (!/^[0-9a-f\-]{36}\.mp4$/.test(videoPath)) throw new Error("Bad ad path");
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const { writeFile } = await import("node:fs/promises");
  const res = await storage().send(new GetObjectCommand({ Bucket: AD_BUCKET, Key: videoPath }));
  const bytes = Buffer.from(await res.Body!.transformToByteArray());
  if (bytes.length < 10_000) throw new Error("The kept ad video is not readable");
  await writeFile(dest, bytes);
}
