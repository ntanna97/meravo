// One-page uploads: recognise each export from its column headings, and fill in anything the file itself doesn't
// say (the Amazon report's dates) so the brand never has to type. Pure code, unit-tested; the page does the rest.

import { guessColumnMap } from "../import/fields.ts";
import { guessSkuColumns } from "../sku/imports.ts";
import { guessColumns } from "../commerce/imports.ts";
import { guessVideoColumns } from "../briefs/videos.ts";
import { guessResultColumns } from "../experiments/results.ts";
import { detectFeed, type Feed } from "../skills/feeds.ts";

export type DataKind = "products" | "amazon_sales" | "dtc_sales" | "shop_orders" | "ad_spend" | "shop_videos" | "test_results";

export const DATA_KINDS: Record<DataKind, { label: string; where: string; order: number }> = {
  products: { label: "Product catalogue", where: "Shopify → Products → Export, or any product list", order: 0 },
  amazon_sales: { label: "Amazon sales (Business Report)", where: "Seller Central → Reports → Business Reports → by Child Item", order: 1 },
  dtc_sales: { label: "Website sales (Shopify orders)", where: "Shopify → Orders → Export", order: 2 },
  shop_orders: { label: "TikTok Shop orders", where: "Seller Center → Orders → Export", order: 3 },
  ad_spend: { label: "TikTok Ads spend", where: "Ads Manager → Campaigns → by day → Export", order: 4 },
  shop_videos: { label: "TikTok Shop video performance", where: "Seller Center → Analytics → Videos → Export", order: 5 },
  test_results: { label: "TikTok Ads report for a Meravo test", where: "Ads Manager → ad groups MRV-…-A / -B → by day → Export", order: 6 },
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const has = (n: Set<string>, ...any: string[]) => any.some((x) => n.has(x));
const hasPrefix = (n: Set<string>, ...any: string[]) => [...n].some((h) => any.some((x) => h.startsWith(x)));

export const TEST_CODE = /\bMRV-[A-Z0-9]{6}\b/i;

/**
 * Which export is this? Each kind has a "fingerprint" (headings that only that export has) and needs its reader's
 * required columns to be found. Order matters: the most specific fingerprints are checked first.
 */
export function detectKind(headers: string[], sample: Record<string, string>[] = []): { kind: DataKind; map: Record<string, string | undefined> } | null {
  const n = new Set(headers.map(norm));
  const filled = (map: Record<string, string | undefined>, keys: string[]) => keys.every((k) => !!map[k]);

  // Amazon Business Report: units ordered + ordered product sales (+ usually ASINs).
  if (has(n, "unitsordered", "unitsorderedtotal") && hasPrefix(n, "orderedproductsales")) {
    const m = guessSkuColumns(headers, "amazon");
    if (filled(m, ["title", "units", "sales"])) return { kind: "amazon_sales", map: m };
  }
  // Shopify orders export: "Lineitem …" columns.
  if (has(n, "lineitemname") && has(n, "lineitemquantity")) {
    const m = guessSkuColumns(headers, "dtc");
    if (filled(m, ["created", "name", "quantity", "price"])) return { kind: "dtc_sales", map: m };
  }
  // TikTok Ads report with Meravo test ad groups (MRV-XXXXXX-A/B).
  if (has(n, "adgroupname", "adgroup")) {
    const m = guessResultColumns(headers);
    const col = m.ad_group;
    if (col && sample.some((r) => TEST_CODE.test(String(r[col] ?? ""))) && filled(m, ["ad_group", "day", "spend", "impressions"])) {
      return { kind: "test_results", map: m };
    }
  }
  // TikTok Shop video performance: a video id/link plus views and GMV.
  if (hasPrefix(n, "videoid", "videolink", "videourl") && hasPrefix(n, "videoviews", "views") && hasPrefix(n, "videogmv", "gmv")) {
    const m = guessVideoColumns(headers);
    if (filled(m, ["video", "views", "gmv"])) return { kind: "shop_videos", map: m };
  }
  // TikTok Shop orders: order id + created time + (SKU subtotal | seller SKU).
  if (has(n, "orderid", "orderno", "ordernumber") && hasPrefix(n, "skusubtotal", "sellersku", "skuid", "createdtime")) {
    const m = guessColumns(headers, "shop_orders");
    if (filled(m, ["order_id", "created", "product_name", "quantity"]) && (m.gross || m.net)) return { kind: "shop_orders", map: m };
  }
  // TikTok Ads spend: cost + a day column + campaign or impressions (and no order/product columns).
  if (has(n, "cost", "spend", "totalcost", "amountspent") && !has(n, "orderid", "lineitemname", "title", "productname")) {
    const m = guessColumns(headers, "ad_spend");
    if (filled(m, ["day", "spend"]) && (m.campaign || m.impressions)) return { kind: "ad_spend", map: m };
  }
  // Product catalogue: a name column plus at least one product detail column, and nothing that looks like sales.
  if (!has(n, "orderid", "unitsordered", "lineitemname", "videoviews", "impressions")) {
    const m = guessColumnMap(headers) as Record<string, string | undefined>;
    const details = ["price", "category", "size", "ingredients", "description", "cost"].filter((k) => m[k]).length;
    if (m.name && details >= 1) return { kind: "products", map: m };
  }
  return null;
}

const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const valid = (y: number, m: number, d: number) => {
  const t = Date.UTC(y, m - 1, d);
  const dt = new Date(t);
  return y >= 2015 && y <= 2100 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? t : null;
};

/** Every date written in a file name, in order: 2026-10-03, 20261003, 10-3-26, 10-03-2026, 10.3.2026. */
export function datesInName(name: string): number[] {
  const out: { at: number; t: number }[] = [];
  const s = name.replace(/\.[a-z0-9]+$/i, "");
  for (const m of s.matchAll(/(?<!\d)(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})(?!\d)/g)) {
    const t = valid(+m[1], +m[2], +m[3]);
    if (t !== null) out.push({ at: m.index ?? 0, t });
  }
  for (const m of s.matchAll(/(?<!\d)(\d{1,2})[-_.](\d{1,2})[-_.](\d{2}|\d{4})(?!\d)/g)) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const t = valid(y, +m[1], +m[2]);
    if (t !== null && !out.some((o) => Math.abs(o.at - (m.index ?? 0)) < 2)) out.push({ at: m.index ?? 0, t });
  }
  return out.sort((a, b) => a.at - b.at).map((o) => o.t);
}

/**
 * Amazon's Business Report has no dates inside it, so we work them out:
 * - two dates in the file name → that range;
 * - one date (Amazon names downloads "BusinessReport-11-2-26.csv" = the download day) → the 30 days before it;
 * - none → the 30 days ending yesterday (Seller Central's usual range).
 */
export function amazonPeriod(fileName: string, todayIso: string): { start: string; end: string; source: "file name" | "download date" | "assumed" } {
  const d = datesInName(fileName);
  if (d.length >= 2) {
    const [a, b] = [Math.min(d[0], d[1]), Math.max(d[0], d[1])];
    return { start: ymd(a), end: ymd(b), source: "file name" };
  }
  const end = d.length === 1 ? d[0] - DAY : Date.parse(`${todayIso}T00:00:00Z`) - DAY;
  return { start: ymd(end - 29 * DAY), end: ymd(end), source: d.length === 1 ? "download date" : "assumed" };
}

/** Meravo test codes found in a test report's ad group column. */
export function testCodes(records: Record<string, string>[], adGroupCol: string | undefined): string[] {
  if (!adGroupCol) return [];
  const set = new Set<string>();
  for (const r of records) {
    const m = String(r[adGroupCol] ?? "").match(TEST_CODE);
    if (m) set.add(m[0].toUpperCase());
  }
  return [...set];
}

/** Import order: products first (sales match to them), then Amazon oldest → newest (newest = "now"), then the rest. */
export function importOrder<T extends { kind: DataKind; periodEnd?: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => DATA_KINDS[a.kind].order - DATA_KINDS[b.kind].order || String(a.periodEnd ?? "").localeCompare(String(b.periodEnd ?? "")));
}

/** What a brand still hasn't given Meravo (shown as a checklist). */
export function missingData(have: Partial<Record<DataKind, boolean>>, productsWithoutCost: number): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  if (!have.products) out.push({ key: "products", text: "Your product list (any CSV with product names and prices)" });
  else if (productsWithoutCost > 0) out.push({ key: "cost", text: `Unit costs for ${productsWithoutCost} product${productsWithoutCost === 1 ? "" : "s"} (Shopify's product export includes "Cost per item")` });
  if (!have.amazon_sales && !have.dtc_sales) out.push({ key: "sales", text: "Sales from Amazon or your website, so SKU priority knows what already sells" });
  if (!have.shop_orders) out.push({ key: "shop_orders", text: "TikTok Shop orders, for Economics" });
  if (!have.ad_spend) out.push({ key: "ad_spend", text: "TikTok Ads spend, for Economics" });
  if (!have.shop_videos) out.push({ key: "shop_videos", text: "TikTok Shop video performance, for weekly briefs" });
  return out;
}

/**
 * One answer for any file dropped on "Your data": a Meravo import (products, sales, TikTok exports, test reports)
 * or one of the ad reports the Skills read. The specific TikTok / Amazon / Shopify fingerprints win; a skill
 * report beats the two loose guesses ("ad spend", "products"), because a Google campaign report or a competitor
 * page sheet would otherwise be taken for them.
 */
export function detectAny(headers: string[], sample: Record<string, string>[] = []):
  | { type: "import"; kind: DataKind; map: Record<string, string | undefined> }
  | { type: "feed"; feed: Feed }
  | null {
  const k = detectKind(headers, sample);
  const f = detectFeed(headers);
  if (k && !(f && (k.kind === "ad_spend" || k.kind === "products"))) return { type: "import", ...k };
  if (f) return { type: "feed", feed: f };
  return null;
}
