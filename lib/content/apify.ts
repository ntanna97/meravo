// Pure helpers for the Apify TikTok scraper (clockworks/tiktok-scraper).
// Kept free of network/database code so they can be unit-tested.

export const APIFY_ACTOR = "clockworks/tiktok-scraper";

// Apify lists this actor "from $1.70 / 1,000 results"; deep mode adds comments + transcription.
export const PRICE_PER_RESULT_USD = { standard: 0.0017, deep: 0.006 } as const;
export const collectMonthlyCapUsd = () => Number(process.env.COLLECT_MONTHLY_CAP_USD ?? "10");

export type CollectionParams = {
  query_type: "hashtag" | "keyword" | "profile";
  terms: string[];
  per_term: number;
  sort: "relevant" | "most_liked" | "latest";
  date_range: "all" | "week" | "month" | "3_months" | "6_months";
  depth: "standard" | "deep";
};

export function estimateCostUsd(p: Pick<CollectionParams, "terms" | "per_term" | "depth">): number {
  return Number((p.terms.length * p.per_term * PRICE_PER_RESULT_USD[p.depth]).toFixed(4));
}

/** A TikTok username as typed ("@Brand.Name", a profile link…) → "brand.name", or null if it isn't one. */
export function parseHandle(raw: string): string | null {
  const t = raw.trim().replace(/^https?:\/\/(www\.)?tiktok\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0].replace(/^@/, "");
  return /^[A-Za-z0-9._]{2,24}$/.test(t) ? t.toLowerCase() : null;
}

/** Clean user-typed terms: split on commas/new lines, trim, drop '#', dedupe, max 10. */
export function parseTerms(raw: string, type: "hashtag" | "keyword" | "profile"): string[] {
  if (type === "profile") return Array.from(new Set(raw.split(/[\n,]+/).map(parseHandle).filter((h): h is string => h !== null))).slice(0, 10);
  const parts = raw
    .split(/[\n,]+/)
    .map((t) => t.trim().replace(/^#+/, ""))
    .map((t) => (type === "hashtag" ? t.replace(/\s+/g, "").toLowerCase() : t.replace(/\s+/g, " ")))
    .filter((t) => t.length > 0 && t.length <= 100);
  return Array.from(new Set(parts)).slice(0, 10);
}

const SORT = { relevant: "MOST_RELEVANT", most_liked: "MOST_LIKED", latest: "LATEST" } as const;
const DATE = {
  all: "ALL_TIME",
  week: "PAST_WEEK",
  month: "PAST_MONTH",
  "3_months": "LAST_3_MONTHS",
  "6_months": "LAST_6_MONTHS",
} as const;

export function buildActorInput(p: CollectionParams): Record<string, unknown> {
  const common = {
    resultsPerPage: p.per_term,
    // Never download video files or images (rights + cost). Text only.
    shouldDownloadVideos: false,
    shouldDownloadCovers: false,
    shouldDownloadAvatars: false,
    shouldDownloadMusicCovers: false,
    shouldDownloadSlideshowImages: false,
    downloadSubtitlesOptions:
      p.depth === "deep" ? "DOWNLOAD_AND_TRANSCRIBE_VIDEOS_WITHOUT_SUBTITLES" : "DOWNLOAD_SUBTITLES",
    scrapeRelatedSearchWords: true,
    scrapeAdditionalAuthorMeta: true,
    ...(p.depth === "deep" ? { commentsPerPost: 20, topLevelCommentsPerPost: 20, maxRepliesPerComment: 0 } : {}),
  };
  if (p.query_type === "hashtag") return { ...common, hashtags: p.terms };
  if (p.query_type === "profile") {
    // A rival brand's own account: its most popular videos (or newest), pinned posts included.
    return { ...common, profiles: p.terms, profileScrapeSections: ["videos"], profileSorting: p.sort === "latest" ? "latest" : "popular", excludePinnedPosts: false };
  }
  return {
    ...common,
    searchQueries: p.terms,
    searchSection: "/video",
    videoSearchSorting: SORT[p.sort],
    videoSearchDateFilter: DATE[p.date_range],
  };
}

type Item = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown, max = 5000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
const obj = (v: unknown): Item => (v && typeof v === "object" ? (v as Item) : {});
const arr = (v: unknown): Item[] => (Array.isArray(v) ? (v as Item[]) : []);

export type VideoRow = {
  external_id: string;
  url: string;
  caption: string | null;
  language: string | null;
  posted_at: string | null;
  duration_s: number | null;
  is_ad: boolean | null;
  is_sponsored: boolean | null;
  is_slideshow: boolean | null;
  has_shop_product: boolean | null;
  location: string | null;
  hashtags: string[];
  mentions: string[];
  effects: string[];
  author_handle: string | null;
  author_name: string | null;
  author_verified: boolean | null;
  author_followers: number | null;
  author_total_likes: number | null;
  author_video_count: number | null;
  author_is_seller: boolean | null;
  author_bio: string | null;
  music_name: string | null;
  music_author: string | null;
  music_original: boolean | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  cover_url: string | null;
  raw: Item;
  matched_term: string | null;
  subtitle_url: string | null;
};

/** Map one Apify result to a library row. Returns null for error items or items without an id. */
export function mapApifyItem(item: Item): VideoRow | null {
  if (item.error || item.errorCode) return null;
  const id = str(item.id, 100);
  const url = str(item.webVideoUrl, 500) ?? str(item.submittedVideoUrl, 500);
  if (!id || !url) return null;
  const a = obj(item.authorMeta);
  const m = obj(item.musicMeta);
  const v = obj(item.videoMeta);
  const subs = arr(v.subtitleLinks);
  const englishSub =
    subs.find((s) => String(s.language ?? "").toLowerCase().startsWith("eng")) ??
    subs.find((s) => String(s.language ?? "").toLowerCase().startsWith("en")) ??
    subs[0];
  const posted = num(item.createTime);

  return {
    external_id: id,
    url,
    caption: str(item.text, 5000),
    language: str(item.textLanguage, 20),
    posted_at: str(item.createTimeISO, 40) ?? (posted ? new Date(posted * 1000).toISOString() : null),
    duration_s: num(v.duration),
    is_ad: bool(item.isAd),
    is_sponsored: bool(item.isSponsored),
    is_slideshow: bool(item.isSlideshow),
    has_shop_product: bool(item.hasTikTokShopProduct),
    location: str(item.locationCreated, 50),
    hashtags: arr(item.hashtags).map((h) => String(h.name ?? "").toLowerCase()).filter(Boolean),
    mentions: (Array.isArray(item.mentions) ? item.mentions : []).map(String).filter(Boolean),
    effects: arr(item.effectStickers).map((e) => String(e.name ?? "")).filter(Boolean),
    author_handle: str(a.name, 100),
    author_name: str(a.nickName, 200),
    author_verified: bool(a.verified),
    author_followers: num(a.fans),
    author_total_likes: num(a.heart),
    author_video_count: num(a.video),
    author_is_seller: bool(obj(a.commerceUserInfo).commerceUser) ?? bool(a.ttSeller),
    author_bio: str(a.signature, 1000),
    music_name: str(m.musicName, 300),
    music_author: str(m.musicAuthor, 300),
    music_original: bool(m.musicOriginal),
    views: num(item.playCount),
    likes: num(item.diggCount),
    comments: num(item.commentCount),
    shares: num(item.shareCount),
    saves: num(item.collectCount),
    cover_url: str(v.coverUrl, 1000),
    raw: item,
    matched_term: str(item.searchQuery, 100) ?? str(obj(item.input).hashtag, 100) ?? (a.name ? `@${str(a.name, 98)}` : null),
    subtitle_url: englishSub ? str(englishSub.downloadLink, 2000) : null,
  };
}

/** WebVTT subtitles -> plain spoken text. */
export function vttToText(vtt: string): string {
  return vtt
    .split(/\r?\n/)
    .filter(
      (l) => l.trim() && !/^WEBVTT/.test(l) && !/-->/.test(l) && !/^\d+$/.test(l.trim()) && !/^(NOTE|STYLE|REGION)/.test(l),
    )
    .map((l) => l.replace(/<[^>]+>/g, "").trim())
    .filter((l, i, all) => l !== all[i - 1]) // drop consecutive duplicates
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20000);
}

/** Comments -> top N by likes, text only (commenter identity is dropped on purpose). */
export function topComments(items: Item[], max = 20): { text: string; likes: number }[] {
  return items
    .map((c) => ({ text: str(c.text, 1000), likes: num(c.diggCount) ?? num(c.likes) ?? 0 }))
    .filter((c): c is { text: string; likes: number } => !!c.text)
    .sort((a, b) => b.likes - a.likes)
    .slice(0, max);
}
