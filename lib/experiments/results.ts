// Reading a TikTok Ads Manager ad group report (CSV, by day) into clean daily rows per
// test version. Used by the browser (column matching + preview) and by the kitchen
// (final validation). Pure code, no network.

export const RESULT_FIELDS = [
  { key: "ad_group", label: "Ad group name", required: true },
  { key: "day", label: "Date / day", required: true },
  { key: "spend", label: "Cost / spend ($)", required: true },
  { key: "impressions", label: "Impressions", required: true },
  { key: "clicks", label: "Clicks", required: false },
  { key: "video_views", label: "Video views", required: false },
  { key: "hook_views", label: "2- or 3-second video views", required: false },
  { key: "engagements", label: "Engagements (likes + comments + shares)", required: false },
  { key: "add_to_carts", label: "Adds to cart", required: false },
  { key: "conversions", label: "Purchases / orders", required: false },
  { key: "gmv", label: "Sales value ($)", required: false },
] as const;
export type ResultField = (typeof RESULT_FIELDS)[number]["key"];
export type ResultColumnMap = Partial<Record<ResultField, string>>;

export const MAX_RESULT_ROWS = 5000;
export const MAX_RESULT_FILE_BYTES = 2 * 1024 * 1024;

const HINTS: Record<ResultField, string[]> = {
  ad_group: ["adgroupname", "adgroup", "adgroupnamename", "campaignadgroupname"],
  day: ["date", "day", "bydate", "bydays", "stattimeday", "time", "reportingstarts"],
  spend: ["cost", "spend", "totalcost", "amountspent", "costusd"],
  impressions: ["impressions", "impression", "impr"],
  clicks: ["clicksdestination", "clicks", "clicksall", "destinationclicks", "linkclicks"],
  video_views: ["videoviews", "videoplayactions", "videoview", "totalvideoviews"],
  hook_views: ["2secondvideoviews", "videoviewsat2s", "2svideoviews", "3secondvideoviews", "videoviewsat3s", "3svideoviews"],
  engagements: ["engagements", "paidengagements", "totalengagement", "engagement"],
  add_to_carts: ["addstocart", "addtocart", "totaladdtocart", "productaddtocart", "shopaddtocart"],
  conversions: ["purchases", "completepayment", "totalcompletepayment", "orders", "conversions", "shoporders", "skuorders"],
  gmv: ["grossrevenue", "totalcompletepaymentvalue", "purchasevalue", "completepaymentvalue", "gmv", "revenue", "salesvalue"],
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Guess which CSV column feeds each field. Exact header matches beat partial ones; each column used once. */
export function guessResultColumns(headers: string[]): ResultColumnMap {
  const map: ResultColumnMap = {};
  const used = new Set<string>();
  const normed = headers.map((h) => ({ h, n: norm(h) }));
  for (const pass of ["exact", "partial"] as const) {
    for (const f of RESULT_FIELDS) {
      if (map[f.key]) continue;
      for (const hint of HINTS[f.key]) {
        const hit = normed.find((c) => !used.has(c.h) && (pass === "exact" ? c.n === hint : c.n.includes(hint)));
        if (hit) {
          map[f.key] = hit.h;
          used.add(hit.h);
          break;
        }
      }
    }
  }
  return map;
}

/** "$1,234.50" -> 1234.5; "-", "" or "N/A" -> null; nonsense -> NaN. */
export function parseNumber(raw: unknown): number | null {
  const s = String(raw ?? "").trim();
  if (s === "" || s === "-" || s === "--" || /^n\/?a$/i.test(s)) return null;
  const n = Number(s.replace(/[$€£,\s%]/g, ""));
  return Number.isFinite(n) ? n : NaN;
}

/** Accepts 2026-11-02, 2026-11-02 00:00:00, 2026/11/02, 11/02/2026. Returns YYYY-MM-DD or null. */
export function parseDay(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  let y: number, m: number, d: number;
  let hit = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [m, d, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** Which version an ad group belongs to, from the name the setup steps gave it (e.g. MRV-AB12CD-B). */
export function variantOf(adGroup: string, code: string): "A" | "B" | null {
  const m = adGroup.toUpperCase().match(new RegExp(`${code.toUpperCase()}[\\s_-]*([AB])\\b`));
  return m ? (m[1] as "A" | "B") : null;
}

export type DailyRow = {
  variant: "A" | "B"; day: string; spend: number; impressions: number;
  clicks: number | null; video_views: number | null; hook_views: number | null; engagements: number | null;
  add_to_carts: number | null; conversions: number | null; gmv: number | null;
};
const COUNTS = ["impressions", "clicks", "video_views", "hook_views", "engagements", "add_to_carts", "conversions"] as const;

export type NormalizeResult = {
  rows: DailyRow[];
  skipped: { row: number; reason: string }[];
  unmatchedAdGroups: string[];
};

/** Turn raw CSV records into one clean row per version per day (duplicates are summed). */
export function normalizeResults(records: Record<string, string>[], map: ResultColumnMap, code: string): NormalizeResult {
  const skipped: NormalizeResult["skipped"] = [];
  const unmatched = new Set<string>();
  const byKey = new Map<string, DailyRow>();
  const get = (r: Record<string, string>, f: ResultField) => (map[f] ? r[map[f] as string] : undefined);

  records.forEach((r, i) => {
    const rowNo = i + 2;
    const adGroup = String(get(r, "ad_group") ?? "").trim();
    if (!adGroup || /^total/i.test(adGroup)) return; // TikTok adds a "Total" row
    const variant = variantOf(adGroup, code);
    if (!variant) {
      unmatched.add(adGroup.slice(0, 120));
      return;
    }
    const day = parseDay(get(r, "day"));
    if (!day) return skipped.push({ row: rowNo, reason: "No readable date. Export the report broken down by day." });
    const spend = parseNumber(get(r, "spend"));
    const impressions = parseNumber(get(r, "impressions"));
    if (spend === null || Number.isNaN(spend) || spend < 0) return skipped.push({ row: rowNo, reason: "Cost isn't a number." });
    if (impressions === null || Number.isNaN(impressions) || impressions < 0) return skipped.push({ row: rowNo, reason: "Impressions isn't a number." });

    const row: DailyRow = {
      variant, day, spend, impressions: Math.round(impressions),
      clicks: null, video_views: null, hook_views: null, engagements: null, add_to_carts: null, conversions: null,
      gmv: null,
    };
    for (const f of COUNTS) {
      if (f === "impressions") continue;
      const v = parseNumber(get(r, f));
      if (v !== null && !Number.isNaN(v) && v >= 0) row[f] = Math.round(v);
    }
    const g = parseNumber(get(r, "gmv"));
    if (g !== null && !Number.isNaN(g) && g >= 0) row.gmv = g;

    const key = `${variant}|${day}`;
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, row);
    else {
      prev.spend += row.spend;
      prev.impressions += row.impressions;
      for (const f of COUNTS) if (f !== "impressions" && row[f] !== null) prev[f] = (prev[f] ?? 0) + (row[f] as number);
      if (row.gmv !== null) prev.gmv = (prev.gmv ?? 0) + row.gmv;
    }
  });

  const rows = [...byKey.values()]
    .map((r) => ({ ...r, spend: Math.round(r.spend * 100) / 100, gmv: r.gmv === null ? null : Math.round(r.gmv * 100) / 100 }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.variant.localeCompare(b.variant));
  return { rows, skipped, unmatchedAdGroups: [...unmatched].slice(0, 20) };
}

/** Kitchen-side re-check of rows sent by the browser. Returns only well-formed rows. */
export function validateDailyRows(input: unknown): DailyRow[] {
  if (!Array.isArray(input)) return [];
  const okCount = (v: unknown) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e12);
  return input.filter((r): r is DailyRow => {
    if (!r || typeof r !== "object") return false;
    const x = r as Record<string, unknown>;
    return (
      (x.variant === "A" || x.variant === "B") &&
      typeof x.day === "string" && parseDay(x.day) === x.day &&
      typeof x.spend === "number" && x.spend >= 0 && x.spend < 1e9 &&
      typeof x.impressions === "number" && okCount(x.impressions) &&
      okCount(x.clicks ?? null) && okCount(x.video_views ?? null) && okCount(x.hook_views ?? null) &&
      okCount(x.engagements ?? null) && okCount(x.add_to_carts ?? null) && okCount(x.conversions ?? null) &&
      (x.gmv === null || x.gmv === undefined || (typeof x.gmv === "number" && x.gmv >= 0 && x.gmv < 1e10))
    );
  });
}
