// Pure helpers for the "Top content" feed (Step 40). No network or database code, so they run in unit tests.
// Creative Center data comes through the Apify actor below (DELIBERATE EXCEPTION, Neil 2026-10-20).

export const CC_ACTOR = "datapeak/tiktok-creative-center";
/** Apify lists $0.0015 per ad and $0.001 per trend; residential proxy traffic comes on top, so we budget double. */
export const CC_PRICE_USD = { ad: 0.003, trend: 0.002 } as const;
export const BROAD_TAGS = ["tiktokmademebuyit", "tiktokshop"] as const;
export const FALLBACK_TAGS = ["beauty", "skincare", "makeup"] as const;
export const TRENDING_COUNT = 5;
export const ADS_PER_RUN = 20;
/** Ad videos kept privately so they can be watched and broken down. */
export const KEEP_TOP_ADS = 10;
export const KEEP_DAYS = 14;
export const MAX_AD_VIDEO_BYTES = 30 * 1024 * 1024;

export type FeedPurpose = "feed_category" | "feed_trending" | "feed_ads_category" | "feed_ads_all";
export const TABS = {
  category: { label: "Your category", purposes: ["feed_category"] as FeedPurpose[] },
  trending: { label: "All of TikTok", purposes: ["feed_trending"] as FeedPurpose[] },
  ads: { label: "Top ads", purposes: ["feed_ads_category", "feed_ads_all"] as FeedPurpose[] },
} as const;
export type Tab = keyof typeof TABS;

const TAG = /^[a-z0-9_]{2,50}$/;

/** "#Skin Care", "skin-care" → "skincare"; null if it can't be a hashtag. */
export function toTag(raw: string): string | null {
  const t = raw.trim().replace(/^#+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  return TAG.test(t) ? t : null;
}

/** Parse a typed list of hashtags (commas / new lines), max 5, deduped. */
export function parseTags(raw: string): string[] {
  return Array.from(new Set(raw.split(/[\n,]+/).map(toTag).filter((t): t is string => t !== null))).slice(0, 5);
}

/** Starting hashtags from the brand's product categories ("Skin care" → #skincare). */
export function suggestTags(categories: (string | null)[]): string[] {
  const tags = Array.from(new Set(categories.filter((c): c is string => !!c).map(toTag).filter((t): t is string => t !== null))).slice(0, 5);
  return tags.length ? tags : [...FALLBACK_TAGS];
}

/** A Creative Center keyword the actor accepts. */
export function cleanKeyword(raw: string | null | undefined): string | null {
  const k = (raw ?? "").trim().replace(/\s+/g, " ");
  return /^[A-Za-z0-9 &'\-]{2,40}$/.test(k) ? k : null;
}

const proxy = { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] };

export function trendingInput(region: string) {
  return { mode: "hashtags", region, period: 7, maxItems: 20, proxyConfiguration: proxy };
}

export function topAdsInput(region: string, keyword: string | null, max = ADS_PER_RUN) {
  return { mode: "topAds", region, period: 7, ...(keyword ? { keyword } : {}), orderBy: "like", fetchAdDetails: true, maxItems: max, proxyConfiguration: proxy };
}

type Item = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown, max = 1000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : null);
const pickKey = (o: Item, ...keys: string[]) => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null);
const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => str(x, 100)).filter((x): x is string => !!x).slice(0, max) : []);

/** This week's trending hashtags, best first: not promoted, valid, no repeats. */
export function pickTrending(items: Item[], n = TRENDING_COUNT): string[] {
  return items
    .filter((i) => !(pickKey(i, "promoted", "isPromoted") === true))
    .map((i) => ({ rank: num(pickKey(i, "rank")) ?? 999, tag: toTag(String(pickKey(i, "name", "hashtag", "hashtagName") ?? "")) }))
    .filter((x): x is { rank: number; tag: string } => x.tag !== null)
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.tag)
    .filter((t, i, all) => all.indexOf(t) === i)
    .slice(0, n);
}

export type AdRow = {
  external_id: string; brand_name: string | null; title: string | null; industry_key: string | null; objective: string | null;
  likes: number | null; comments: number | null; shares: number | null; ctr_score: number | null; cost_tier: number | null;
  duration_s: number | null; landing_page: string | null; keywords: string[]; country_codes: string[]; details_url: string | null;
  video_url: string | null; cover_url: string | null; raw: Item;
};

/** One Creative Center ad from the actor (camelCase or snake_case) → a library row; null if unusable. */
export function mapAd(item: Item): AdRow | null {
  if (item.error || item.errorCode) return null;
  const id = str(pickKey(item, "adId", "ad_id", "id"), 30);
  if (!id || !/^[0-9]{5,25}$/.test(id)) return null;
  const ctr = num(pickKey(item, "ctr"));
  const tier = num(pickKey(item, "costTier", "cost_tier", "cost_score"));
  const details = str(pickKey(item, "detailsUrl", "detail_url", "detailUrl"), 500);
  const https = (u: string | null) => (u && /^https:\/\//.test(u) ? u : null);
  return {
    external_id: id,
    brand_name: str(pickKey(item, "brandName", "brand_name"), 200),
    title: str(pickKey(item, "adTitle", "ad_title", "title"), 1000),
    industry_key: str(pickKey(item, "industryKey", "industry_key"), 60),
    objective: str(pickKey(item, "objectiveKey", "objective_key", "objective"), 60),
    likes: num(pickKey(item, "likes", "like")),
    comments: num(pickKey(item, "comments", "comment")),
    shares: num(pickKey(item, "shares", "share")),
    ctr_score: ctr !== null && ctr >= 0 && ctr <= 1 ? Number(ctr.toFixed(4)) : null,
    cost_tier: tier !== null && tier >= 0 && tier <= 5 ? Math.round(tier) : null,
    duration_s: num(pickKey(item, "videoDurationSeconds", "duration_sec", "duration")),
    landing_page: https(str(pickKey(item, "landingPage", "landing_page"), 1000)),
    keywords: strs(pickKey(item, "keywords"), 50),
    country_codes: strs(pickKey(item, "countryCodes", "country_code", "countries"), 100).filter((c) => /^[A-Z]{2}$/.test(c)),
    details_url: details && /^https:\/\/ads\.tiktok\.com\//.test(details) ? details : null,
    video_url: https(str(pickKey(item, "videoUrl", "video_url_720p", "video_url"), 2000)),
    cover_url: https(str(pickKey(item, "coverUrl", "cover_url"), 2000)),
    raw: item,
  };
}

export type PlannedCollection = {
  purpose: FeedPurpose; name: string; query_type: "hashtag" | "top_ads"; terms: string[]; per_term: number;
};

/** The four weekly collections for one brand. */
export function feedPlan(s: { category_tags: string[]; ad_keyword: string | null }, suggested: string[], trending: string[]): PlannedCollection[] {
  const category = s.category_tags.length ? s.category_tags : suggested.length ? suggested : [...FALLBACK_TAGS];
  const general = Array.from(new Set([...trending, ...BROAD_TAGS])).slice(0, 10);
  const keyword = cleanKeyword(s.ad_keyword) ?? cleanKeyword(category[0]) ?? "beauty";
  return [
    { purpose: "feed_category", name: "Top content: your category", query_type: "hashtag", terms: category, per_term: 20 },
    { purpose: "feed_trending", name: "Top content: all of TikTok", query_type: "hashtag", terms: general, per_term: 15 },
    { purpose: "feed_ads_category", name: `Top ads: ${keyword}`, query_type: "top_ads", terms: [keyword], per_term: ADS_PER_RUN },
    { purpose: "feed_ads_all", name: "Top ads: all industries", query_type: "top_ads", terms: ["all"], per_term: ADS_PER_RUN },
  ];
}

/** Rough cost of one weekly refresh, for the budget check and the settings card. */
export function feedCostEstimate(plan: PlannedCollection[], perVideoUsd: number): number {
  const organic = plan.filter((p) => p.query_type === "hashtag").reduce((a, p) => a + p.terms.length * p.per_term * perVideoUsd, 0);
  const ads = plan.filter((p) => p.query_type === "top_ads").reduce((a, p) => a + p.per_term * CC_PRICE_USD.ad, 0);
  return Number((organic + ads + 20 * CC_PRICE_USD.trend).toFixed(4));
}

/** "2026-W43": one weekly refresh per brand per week. */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const year = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Feed ranking: most views first for videos (ties: engagement rate). */
export function rankVideos<T extends { views: number | null; engagement_rate: number | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (Number(b.views ?? 0) - Number(a.views ?? 0)) || (Number(b.engagement_rate ?? 0) - Number(a.engagement_rate ?? 0)));
}
