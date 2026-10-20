// Reading TikTok Shop's video performance export (Seller Center → Analytics → videos, your own and
// your affiliates'): one row per video with views, orders and sales. Used by the browser (column
// matching + preview) and the kitchen (re-validation). Pure code, no network. No shopper data here.

import { parseNumber } from "../experiments/results.ts";
import { dayOf } from "../commerce/imports.ts";

export const VIDEO_FIELDS = [
  { key: "video", label: "Video ID or link", required: true },
  { key: "creator", label: "Creator username", required: false },
  { key: "posted", label: "Post date", required: false },
  { key: "caption", label: "Video title / caption", required: false },
  { key: "product", label: "Product name", required: false },
  { key: "views", label: "Video views", required: true },
  { key: "gmv", label: "Sales (GMV, $)", required: true },
  { key: "orders", label: "Orders", required: false },
] as const;
export type VideoField = (typeof VIDEO_FIELDS)[number]["key"];
export type VideoColumnMap = Partial<Record<VideoField, string>>;

const HINTS: Record<VideoField, string[]> = {
  video: ["videoid", "videolink", "videourl", "video", "link"],
  creator: ["creatorusername", "creatorhandle", "username", "creatorname", "creator", "account"],
  posted: ["posttime", "publishtime", "postdate", "publisheddate", "videopostdate", "createdtime", "date"],
  caption: ["videotitle", "videodescription", "caption", "title", "description"],
  product: ["productname", "product", "products", "itemname"],
  views: ["videoviews", "views", "vv", "plays", "videoplays"],
  gmv: ["videogmv", "gmv", "grossmerchandisevalue", "revenue", "sales", "attributedgmv"],
  orders: ["videoorders", "orders", "skuorders", "itemssold", "unitssold"],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function guessVideoColumns(headers: string[]): VideoColumnMap {
  const map: VideoColumnMap = {};
  const used = new Set<string>();
  const normed = headers.map((h) => ({ h, n: norm(h) }));
  for (const pass of ["exact", "partial"] as const) {
    for (const f of VIDEO_FIELDS) {
      if (map[f.key]) continue;
      for (const hint of HINTS[f.key]) {
        const hit = normed.find((c) => !used.has(c.h) && (pass === "exact" ? c.n === hint : c.n.startsWith(hint)));
        if (hit) { map[f.key] = hit.h; used.add(hit.h); break; }
      }
    }
  }
  return map;
}

/** TikTok video ID from a link like …/video/7301234567890123456, or a bare ID. Null if neither. */
export function tiktokVideoId(raw: string): string | null {
  const s = raw.trim();
  const m = s.match(/\/video\/(\d{15,22})/) ?? s.match(/^'?(\d{15,22})$/);
  return m ? m[1] : null;
}

/** Stable reference for a row: the TikTok video ID when we have it, otherwise a short fingerprint. */
export function videoRef(video: string, creator: string | null, posted: string | null, caption: string | null): string {
  const id = tiktokVideoId(video);
  if (id) return id;
  const basis = `${video.trim().toLowerCase()}|${(creator ?? "").toLowerCase()}|${posted ?? ""}|${(caption ?? "").slice(0, 80).toLowerCase()}`;
  let h = 5381;
  for (let i = 0; i < basis.length; i++) h = ((h * 33) ^ basis.charCodeAt(i)) >>> 0;
  return `x${h.toString(16)}`;
}

export type ShopVideo = {
  video_ref: string; tiktok_id: string | null; creator: string | null; posted_on: string | null; caption: string | null;
  product_name: string | null; views: number; gmv: number; orders: number | null;
};

export function normalizeVideos(records: Record<string, string>[], map: VideoColumnMap) {
  const get = (r: Record<string, string>, f: VideoField) => (map[f] ? r[map[f] as string] : undefined);
  const byRef = new Map<string, ShopVideo>();
  const skipped: { row: number; reason: string }[] = [];
  records.forEach((r, i) => {
    const row = i + 2;
    const video = String(get(r, "video") ?? "").trim();
    if (!video || /^total/i.test(video)) return;
    const views = parseNumber(get(r, "views"));
    const gmv = parseNumber(get(r, "gmv"));
    if (views === null || Number.isNaN(views) || views < 0) return skipped.push({ row, reason: "Views isn't a number." });
    if (gmv === null || Number.isNaN(gmv) || gmv < 0) return skipped.push({ row, reason: "Sales isn't a number." });
    const orders = parseNumber(get(r, "orders"));
    const creator = (String(get(r, "creator") ?? "").trim().replace(/^@/, "") || null)?.slice(0, 100) ?? null;
    const posted = dayOf(get(r, "posted"));
    const caption = (String(get(r, "caption") ?? "").trim() || null)?.slice(0, 1000) ?? null;
    const ref = videoRef(video, creator, posted, caption);
    const cur: ShopVideo = {
      video_ref: ref, tiktok_id: tiktokVideoId(video), creator, posted_on: posted, caption,
      product_name: (String(get(r, "product") ?? "").trim() || null)?.slice(0, 300) ?? null,
      views: Math.round(views), gmv: Math.round(gmv * 100) / 100, orders: orders === null || Number.isNaN(orders) ? null : Math.round(orders),
    };
    const prev = byRef.get(ref);
    // The same video can appear once per product it sold: add the numbers up.
    if (prev) {
      prev.gmv = Math.round((prev.gmv + cur.gmv) * 100) / 100;
      prev.orders = prev.orders === null && cur.orders === null ? null : (prev.orders ?? 0) + (cur.orders ?? 0);
      prev.views = Math.max(prev.views, cur.views);
      if (!prev.product_name && cur.product_name) prev.product_name = cur.product_name;
    } else byRef.set(ref, cur);
  });
  return { videos: [...byRef.values()], skipped };
}

export function validShopVideos(input: unknown): ShopVideo[] {
  if (!Array.isArray(input)) return [];
  const str = (v: unknown, n: number) => v === null || v === undefined || (typeof v === "string" && v.length <= n);
  return input.filter((x): x is ShopVideo => {
    if (!x || typeof x !== "object") return false;
    const r = x as Record<string, unknown>;
    return typeof r.video_ref === "string" && /^(\d{15,22}|x[0-9a-f]{1,8})$/.test(r.video_ref) &&
      (r.tiktok_id === null || r.tiktok_id === undefined || (typeof r.tiktok_id === "string" && /^\d{15,22}$/.test(r.tiktok_id))) &&
      str(r.creator, 100) && str(r.caption, 1000) && str(r.product_name, 300) &&
      (r.posted_on === null || r.posted_on === undefined || (typeof r.posted_on === "string" && dayOf(r.posted_on) === r.posted_on)) &&
      Number.isInteger(r.views) && (r.views as number) >= 0 && (r.views as number) < 1e12 &&
      typeof r.gmv === "number" && r.gmv >= 0 && r.gmv < 1e10 &&
      (r.orders === null || r.orders === undefined || (Number.isInteger(r.orders) && (r.orders as number) >= 0));
  });
}

/** Sales per 1,000 views, the headline number for "what sells". */
export const gmvPer1k = (gmv: number, views: number) => (views > 0 ? (gmv / views) * 1000 : null);
