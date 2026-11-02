// SKU prioritization (PRD P2 · L1): read the sales exports a brand already has (Amazon Seller Central Business Report
// by child item; Shopify orders export) into one shape: units and sales per SKU per period. Pure, unit-tested.
// Privacy: only SKU / ASIN / product / date / quantity / money / status columns are read. Shopper names, emails and
// addresses in the Shopify export never leave the browser and the file isn't stored.

import { parseNumber } from "../experiments/results.ts";
import { dayOf } from "../commerce/imports.ts";

export type SkuChannel = "amazon" | "dtc";
export type SkuSales = {
  channel: SkuChannel; period_start: string; period_end: string; sku: string | null; asin: string | null;
  product_name: string; units: number; sales: number; sessions: number | null; returns: number | null;
};
export type SkuMap = Partial<Record<string, string>>;

export const AMAZON_FIELDS = [
  { key: "asin", label: "(Child) ASIN", required: false },
  { key: "sku", label: "SKU", required: false },
  { key: "title", label: "Title / product name", required: true },
  { key: "units", label: "Units ordered", required: true },
  { key: "sales", label: "Ordered product sales ($)", required: true },
  { key: "sessions", label: "Sessions (total)", required: false },
] as const;

export const DTC_FIELDS = [
  { key: "created", label: "Order date (Created at)", required: true },
  { key: "name", label: "Line item name", required: true },
  { key: "sku", label: "Line item SKU", required: false },
  { key: "quantity", label: "Line item quantity", required: true },
  { key: "price", label: "Line item price ($)", required: true },
  { key: "financial", label: "Financial status", required: false },
  { key: "cancelled", label: "Cancelled at", required: false },
] as const;

const HINTS: Record<string, string[]> = {
  asin: ["childasin", "asin", "parentasin"],
  sku: ["sku", "lineitemsku", "sellersku"],
  title: ["title", "productname", "itemname"],
  units: ["unitsordered", "units", "unitsorderedtotal"],
  sales: ["orderedproductsales", "orderedproductsalestotal", "productsales", "sales"],
  sessions: ["sessionstotal", "sessions"],
  created: ["createdat", "orderdate", "created", "date"],
  name: ["lineitemname", "productname", "itemname"],
  quantity: ["lineitemquantity", "quantity", "qty"],
  price: ["lineitemprice", "price"],
  financial: ["financialstatus"],
  cancelled: ["cancelledat"],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function guessSkuColumns(headers: string[], channel: SkuChannel): SkuMap {
  const fields = channel === "amazon" ? AMAZON_FIELDS : DTC_FIELDS;
  const map: SkuMap = {};
  const used = new Set<string>();
  const normed = headers.map((h) => ({ h, n: norm(h) }));
  for (const pass of ["exact", "partial"] as const) {
    for (const f of fields) {
      if (map[f.key]) continue;
      for (const hint of HINTS[f.key]) {
        const hit = normed.find((c) => !used.has(c.h) && (pass === "exact" ? c.n === hint : c.n.startsWith(hint)));
        if (hit) { map[f.key] = hit.h; used.add(hit.h); break; }
      }
    }
  }
  return map;
}

const num = (v: unknown) => { const n = parseNumber(v); return n === null || Number.isNaN(n) ? null : n; };
const text = (v: unknown, max: number) => { const s = String(v ?? "").trim(); return s ? s.slice(0, max) : null; };
const ymd = /^\d{4}-\d{2}-\d{2}$/;
const keyOf = (r: { sku: string | null; asin: string | null; product_name: string }) => (r.sku ?? r.asin ?? r.product_name).toLowerCase();

/** Amazon Business Report (by child item) for a period the brand picks on upload (the report itself has no dates). */
export function normalizeAmazon(records: Record<string, string>[], map: SkuMap, period: { start: string; end: string }) {
  const skipped: { row: number; reason: string }[] = [];
  if (!ymd.test(period.start) || !ymd.test(period.end) || period.end < period.start) return { rows: [] as SkuSales[], skipped: [{ row: 0, reason: "Pick the report's start and end dates." }] };
  const get = (r: Record<string, string>, f: string) => (map[f] ? r[map[f] as string] : undefined);
  const by = new Map<string, SkuSales>();
  records.forEach((r, i) => {
    const row = i + 2;
    const title = text(get(r, "title"), 300);
    if (!title || /^total/i.test(title)) return;
    const units = num(get(r, "units"));
    const sales = num(get(r, "sales"));
    if (units === null || units < 0) return skipped.push({ row, reason: "Units isn't a number." });
    if (sales === null || sales < 0) return skipped.push({ row, reason: "Sales isn't a number." });
    const sessions = num(get(r, "sessions"));
    const asin = text(get(r, "asin"), 20);
    const cur: SkuSales = {
      channel: "amazon", period_start: period.start, period_end: period.end, sku: text(get(r, "sku"), 100), asin: asin && /^[A-Z0-9]{10}$/i.test(asin) ? asin.toUpperCase() : null,
      product_name: title, units: Math.round(units), sales: Math.round(sales * 100) / 100, sessions: sessions === null || sessions < 0 ? null : Math.round(sessions), returns: null,
    };
    const prev = by.get(keyOf(cur));
    if (prev) { prev.units += cur.units; prev.sales = Math.round((prev.sales + cur.sales) * 100) / 100; prev.sessions = prev.sessions === null && cur.sessions === null ? null : (prev.sessions ?? 0) + (cur.sessions ?? 0); }
    else by.set(keyOf(cur), cur);
  });
  return { rows: [...by.values()], skipped };
}

/** Shopify orders export → units, sales and refunded units per SKU per calendar month. Cancelled orders left out. */
export function normalizeShopify(records: Record<string, string>[], map: SkuMap) {
  const skipped: { row: number; reason: string }[] = [];
  let first: string | null = null, last: string | null = null;
  const get = (r: Record<string, string>, f: string) => (map[f] ? r[map[f] as string] : undefined);
  const by = new Map<string, SkuSales>();
  records.forEach((r, i) => {
    const row = i + 2;
    const name = text(get(r, "name"), 300);
    if (!name) return; // Shopify repeats order rows without line items (shipping lines etc.)
    if (text(get(r, "cancelled"), 40)) return;
    const day = dayOf(get(r, "created"));
    if (!day) return skipped.push({ row, reason: "No readable order date." });
    const qty = num(get(r, "quantity"));
    const price = num(get(r, "price"));
    if (qty === null || qty < 0 || !Number.isInteger(qty)) return skipped.push({ row, reason: "Quantity isn't a whole number." });
    if (price === null || price < 0) return skipped.push({ row, reason: "Price isn't a number." });
    const refunded = /refunded/.test(String(get(r, "financial") ?? "").toLowerCase()) && !/partially/.test(String(get(r, "financial") ?? "").toLowerCase());
    const month = day.slice(0, 7);
    const start = `${month}-01`;
    const endD = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const sku = text(get(r, "sku"), 100);
    const k = `${month}|${(sku ?? name).toLowerCase()}`;
    const cur = by.get(k) ?? { channel: "dtc" as const, period_start: start, period_end: endD, sku, asin: null, product_name: name, units: 0, sales: 0, sessions: null, returns: 0 };
    cur.units += qty;
    cur.sales = Math.round((cur.sales + qty * price) * 100) / 100;
    if (refunded) cur.returns = (cur.returns ?? 0) + qty;
    by.set(k, cur);
    if (!first || day < first) first = day;
    if (!last || day > last) last = day;
  });
  // Months are trimmed to the days the export actually covers, so a file that ends on the 1st
  // doesn't count as a whole month (which would shrink "units a month").
  const rows = [...by.values()].map((r) => ({
    ...r,
    period_start: first && first > r.period_start ? first : r.period_start,
    period_end: last && last < r.period_end ? last : r.period_end,
  }));
  return { rows, skipped };
}

/** Kitchen-side re-check of rows sent by the browser. Returns only well-formed rows. */
export function validSkuSales(input: unknown): SkuSales[] {
  if (!Array.isArray(input)) return [];
  const okNum = (n: unknown, max = 1e10) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < max;
  const okOpt = (n: unknown) => n === null || n === undefined || (okNum(n) && Number.isInteger(n));
  const okText = (s: unknown, max: number) => s === null || s === undefined || (typeof s === "string" && s.length <= max);
  return (input as Record<string, unknown>[]).filter((r) =>
    r && (r.channel === "amazon" || r.channel === "dtc") && typeof r.period_start === "string" && ymd.test(r.period_start) &&
    typeof r.period_end === "string" && ymd.test(r.period_end) && r.period_end >= r.period_start &&
    typeof r.product_name === "string" && r.product_name.length > 0 && r.product_name.length <= 300 &&
    okText(r.sku, 100) && okText(r.asin, 20) && okNum(r.units) && Number.isInteger(r.units) && okNum(r.sales) && okOpt(r.sessions) && okOpt(r.returns),
  ) as unknown as SkuSales[];
}

/** Match a sales row to a Meravo product: exact SKU first, then name (longest product name contained wins). */
export function matchSkuProduct(row: { sku: string | null; product_name: string }, products: { id: string; name: string; sku?: string | null }[]): string | null {
  if (row.sku) {
    const hit = products.find((p) => p.sku && p.sku.trim().toLowerCase() === row.sku!.trim().toLowerCase());
    if (hit) return hit.id;
  }
  const n = row.product_name.toLowerCase().replace(/\s+/g, " ").trim();
  let best: { id: string; len: number } | null = null;
  for (const p of products) {
    const pn = p.name.toLowerCase().replace(/\s+/g, " ").trim();
    if (pn.length >= 3 && n.includes(pn) && (!best || pn.length > best.len)) best = { id: p.id, len: pn.length };
  }
  return best?.id ?? null;
}
