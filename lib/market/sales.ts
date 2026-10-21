// Public skincare sales tracker (Step 44). Pure helpers: the scraper's input, reading its products, and the
// maths that turns TikTok Shop's running "sold" totals into units per day and sales jumps.
// No network or database code, so it runs in the unit tests.

export const MARKET_ACTOR = "jmlp/tiktok-shop-scraper";
export const marketMonthlyCapUsd = () => Number(process.env.MARKET_MONTHLY_CAP_USD ?? "15");
export const trackerEnabled = () => process.env.SALES_TRACKER_ENABLED === "true";
/** Budget guess per run (pay-per-product plus proxy traffic), used only for the monthly cap check. */
export const EST_RUN_USD = 0.25;

/** What "skincare" means for the tracker: the searches it runs every day. */
export const SKINCARE_QUERIES = [
  "face serum", "moisturizer", "sunscreen spf", "facial cleanser", "toner", "retinol",
  "vitamin c serum", "niacinamide", "eye cream", "face mask", "acne patches", "exfoliator",
] as const;

export function snapshotInput(queries: readonly string[] = SKINCARE_QUERIES, perSearch = 50, max = 600) {
  return { searchQueries: [...queries], maxProductsPerSearch: perSearch, maxProducts: max, scrapeProductDetails: false, maxConcurrency: 5 };
}

type Item = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v.replace(/,/g, ""))) ? Number(v.replace(/,/g, "")) : null);
const str = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : null);

export type MarketProductRow = {
  external_id: string; title: string; brand: string | null; shop_name: string | null; shop_external_id: string | null;
  categories: string[]; url: string | null; found_by: string | null; sold_count: number; price: number | null;
  currency: string | null; rating: number | null; review_count: number | null;
};

const BEAUTY = /beauty|skin|personal care|face|facial|sun ?care|moistur|serum|cleans/i;

/** One scraper product → a tracker row. Null when unusable or clearly not skincare. */
export function mapMarketProduct(item: Item): MarketProductRow | null {
  if (item.error || item.errorCode) return null;
  const id = str(item.product_id ?? item.productId ?? item.id, 30);
  const title = str(item.title, 500);
  const sold = num(item.sold_count ?? item.soldCount);
  if (!id || !/^[0-9]{5,25}$/.test(id) || !title || sold === null || sold < 0) return null;
  const categories = (Array.isArray(item.categories) ? item.categories : []).map((c) => str(c, 100)).filter((c): c is string => !!c).slice(0, 10);
  if (categories.length && !categories.some((c) => BEAUTY.test(c))) return null;
  const shopUrl = str(item.shop_url, 500);
  const shopId = shopUrl?.match(/\/(\d{5,25})(?:[/?#]|$)/)?.[1] ?? null;
  const url = str(item.url, 1000);
  const rating = num(item.rating);
  const cur = str(item.currency, 3);
  return {
    external_id: id, title, brand: str(item.brand, 200), shop_name: str(item.shop_name, 200), shop_external_id: shopId, categories,
    url: url && /^https:\/\/(shop|www)\.tiktok\.com\//.test(url) ? url : null,
    found_by: str(item.source ?? item.searchQuery, 100), sold_count: Math.round(sold), price: num(item.price),
    currency: cur && /^[A-Z]{3}$/.test(cur) ? cur : null, rating: rating !== null && rating >= 0 && rating <= 5 ? rating : null,
    review_count: num(item.review_count),
  };
}

export type Snap = { date: string; sold: number }; // date = YYYY-MM-DD
export type DayUnits = { date: string; units: number; days: number };

const dayNum = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** Running totals → units sold per day. A gap of several days is spread evenly; drops (returns) count as 0. */
export function dailyUnits(snaps: Snap[]): DayUnits[] {
  const s = [...snaps].sort((a, b) => a.date.localeCompare(b.date));
  const out: DayUnits[] = [];
  for (let i = 1; i < s.length; i++) {
    const days = Math.max(1, Math.round(dayNum(s[i].date) - dayNum(s[i - 1].date)));
    out.push({ date: s[i].date, units: Math.max(0, s[i].sold - s[i - 1].sold) / days, days });
  }
  return out;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

export type Jump = { date: string; units: number; baseline: number; ratio: number };

/** Days that sold at least `factor`× the usual (median of the previous `window` days) and at least `minUnits`. */
export function detectJumps(days: DayUnits[], o: { window?: number; factor?: number; minUnits?: number; minHistory?: number } = {}): Jump[] {
  const window = o.window ?? 7, factor = o.factor ?? 3, minUnits = o.minUnits ?? 30, minHistory = o.minHistory ?? 3;
  const out: Jump[] = [];
  for (let i = 0; i < days.length; i++) {
    const prev = days.slice(Math.max(0, i - window), i).map((d) => d.units);
    if (prev.length < minHistory) continue;
    const base = median(prev);
    const u = days[i].units;
    if (u >= minUnits && u >= factor * Math.max(base, 1)) out.push({ date: days[i].date, units: Math.round(u), baseline: Math.round(base), ratio: Number((u / Math.max(base, 1)).toFixed(1)) });
  }
  return out;
}

/** Units sold over the last n days, from the running totals (null until the history covers it). */
export function unitsOver(snaps: Snap[], n: number): number | null {
  const s = [...snaps].sort((a, b) => a.date.localeCompare(b.date));
  if (s.length < 2) return null;
  const last = s[s.length - 1];
  const target = dayNum(last.date) - n;
  const start = [...s].reverse().find((x) => dayNum(x.date) <= target);
  if (!start) return null;
  return Math.max(0, last.sold - start.sold);
}

export function summarise(snaps: Snap[]) {
  const days = dailyUnits(snaps);
  return {
    historyDays: snaps.length ? Math.round(dayNum([...snaps].sort((a, b) => b.date.localeCompare(a.date))[0].date) - dayNum([...snaps].sort((a, b) => a.date.localeCompare(b.date))[0].date)) : 0,
    units7d: unitsOver(snaps, 7),
    units28d: unitsOver(snaps, 28),
    lastDay: days.length ? Math.round(days[days.length - 1].units) : null,
    jumps: detectJumps(days),
    days,
  };
}

/** Today's date in New York, YYYY-MM-DD (one snapshot per day). */
export function todayNY(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
