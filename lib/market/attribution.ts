// Step 45: which videos probably caused a skincare sales jump. Pure helpers (no network or database), so the
// unit tests cover them: the search to run for a product, whether a found video really belongs to the product,
// and how a jump's extra units are shared between the videos posted just before it.

import type { Jump } from "./sales.ts";

/** How many videos to fetch per product search, and the most jumps searched per day. */
export const RESULTS_PER_SEARCH = 15;
export const MAX_JUMPS_PER_RUN = 10;
/** Videos posted up to this many days before a jump (and on the jump day itself) are candidates. */
export const WINDOW_DAYS = 3;
/** Bump when the sharing rule changes (stored on every credit). */
export const METHOD_VERSION = 1;
/** Budget guess per matching run: 10 searches × 15 videos at ~$1.70 per 1,000. */
export const EST_MATCH_USD = 0.3;

const STOP = new Set([
  "the", "and", "for", "with", "you", "your", "new", "best", "set", "kit", "pack", "of", "in", "to", "a", "an", "by", "on",
  "ml", "oz", "fl", "g", "mg", "pcs", "count", "ct", "x", "free", "skin", "all", "type", "types", "travel", "size", "mini",
  "deal", "sale", "gift", "official", "original", "authentic",
]);

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

/** A short TikTok search for a product: its brand plus a few meaningful title words (no sizes or numbers). */
export function productQuery(title: string, brand: string | null): string {
  const b = brand ? words(brand) : [];
  const keep: string[] = [];
  for (const w of words(title)) {
    if (STOP.has(w) || /\d/.test(w) || w.length < 3 || b.includes(w) || keep.includes(w)) continue;
    keep.push(w);
    if (keep.length === 3) break;
  }
  return [...b, ...keep].join(" ").slice(0, 60).trim();
}

/** The brand to look for: the listed brand, else the shop name without "official / shop / store". */
export function brandName(brand: string | null, shopName: string | null): string | null {
  if (brand?.trim()) return brand.trim();
  const s = (shopName ?? "").replace(/\b(official|shop|store|us|usa|beauty store)\b/gi, " ").replace(/\s+/g, " ").trim();
  return s.length >= 3 ? s : null;
}

export type FoundVideo = {
  raw: unknown;
  caption: string | null;
  hashtags: string[];
  author_handle: string | null;
  author_name: string | null;
  has_shop_product: boolean | null;
};

/**
 * Does this video belong to the product?
 * - "anchor": the video's data contains the product's exact TikTok Shop id (it links to this product).
 * - "search": it links to some TikTok Shop product AND names the brand in its caption, hashtags or account.
 * - null: not good enough (we don't guess).
 */
export function linkType(v: FoundVideo, productExternalId: string, brand: string | null): "anchor" | "search" | null {
  let raw = "";
  try { raw = JSON.stringify(v.raw ?? ""); } catch { raw = ""; }
  if (productExternalId && new RegExp(`(^|[^0-9])${productExternalId}([^0-9]|$)`).test(raw)) return "anchor";
  if (!v.has_shop_product || !brand) return null;
  const b = words(brand).join("");
  if (b.length < 3) return null;
  const hay = [v.caption ?? "", ...v.hashtags, v.author_handle ?? "", v.author_name ?? ""].map((s) => words(s).join("")).join(" ");
  return hay.includes(b) ? "search" : null;
}

const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** A video's posting day in New York (YYYY-MM-DD), the same clock as the daily snapshots. */
export function postedDayNY(iso: string | null): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** Extra units in a jump = units that day minus the usual day. */
export const extraUnits = (j: Pick<Jump, "units" | "baseline">) => Math.max(0, j.units - j.baseline);

export type Candidate = { videoId: string; postedDay: string | null; views: number | null; link: "anchor" | "search" };
export type Credit = {
  videoId: string; jumpDate: string; extraUnits: number; share: number; estUnits: number;
  confidence: "high" | "medium" | "low"; candidates: number;
};

/**
 * Share a jump's extra units between the linked videos posted in the WINDOW_DAYS before it (or that day).
 * Weight = views × (1.5 if it links to this exact product) ÷ (1 + days before the jump). Videos with no views
 * count as 1 view. Returns [] when no video fits ("unexplained" jump).
 */
export function attribute(jump: Pick<Jump, "date" | "units" | "baseline">, videos: Candidate[], windowDays = WINDOW_DAYS): Credit[] {
  const extra = extraUnits(jump);
  if (extra <= 0) return [];
  const jd = dayNum(jump.date);
  const seen = new Set<string>();
  const fits = videos.flatMap((v) => {
    if (!v.postedDay || seen.has(v.videoId)) return [];
    const before = jd - dayNum(v.postedDay);
    if (before < 0 || before > windowDays) return [];
    seen.add(v.videoId);
    return [{ v, w: Math.max(1, v.views ?? 0) * (v.link === "anchor" ? 1.5 : 1) / (1 + before) }];
  });
  if (!fits.length) return [];
  const total = fits.reduce((s, f) => s + f.w, 0);
  return fits
    .map(({ v, w }) => {
      const share = w / total;
      const confidence: Credit["confidence"] =
        v.link === "anchor" && share >= 0.6 ? "high" : share >= 0.6 || (v.link === "anchor" && share >= 0.3) ? "medium" : "low";
      return {
        videoId: v.videoId, jumpDate: jump.date, extraUnits: Math.round(extra * 10) / 10, share: Math.round(share * 10_000) / 10_000,
        estUnits: Math.round(extra * share * 10) / 10, confidence, candidates: fits.length,
      };
    })
    .sort((a, b) => b.estUnits - a.estUnits);
}

/** The jumps worth searching today: recent, not searched before, biggest extra units first. */
export function jumpsToSearch(
  byProduct: { productId: string; jumps: Jump[] }[], searched: Set<string>, today: string, maxAgeDays = 7, max = MAX_JUMPS_PER_RUN,
): { productId: string; jump: Jump }[] {
  const t = dayNum(today);
  return byProduct
    .flatMap((p) => p.jumps.map((jump) => ({ productId: p.productId, jump })))
    .filter((x) => t - dayNum(x.jump.date) <= maxAgeDays && !searched.has(`${x.productId}|${x.jump.date}`))
    .sort((a, b) => extraUnits(b.jump) - extraUnits(a.jump))
    .slice(0, max);
}

/** Units moved per 1,000 views (null without views). */
export const unitsPer1k = (est: number, views: number | null) => (views && views > 0 ? Math.round((est / views) * 1000 * 100) / 100 : null);

/** Credits → one line per video (a video can help several jumps), most units first. */
export function topMovers<T extends { video_id: string; est_units: number | string; confidence: string }>(credits: T[]) {
  const rank = { high: 3, medium: 2, low: 1 } as Record<string, number>;
  const by = new Map<string, { video_id: string; est_units: number; jumps: number; best: string }>();
  for (const c of credits) {
    const cur = by.get(c.video_id) ?? { video_id: c.video_id, est_units: 0, jumps: 0, best: "low" };
    cur.est_units += Number(c.est_units);
    cur.jumps += 1;
    if ((rank[c.confidence] ?? 0) > (rank[cur.best] ?? 0)) cur.best = c.confidence;
    by.set(c.video_id, cur);
  }
  return [...by.values()].map((x) => ({ ...x, est_units: Math.round(x.est_units * 10) / 10 })).sort((a, b) => b.est_units - a.est_units);
}
