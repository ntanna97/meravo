// Reading TikTok Shop order exports and TikTok Ads spend exports into clean rows for the
// economics dashboard. Used by the browser (column matching + preview) and the kitchen
// (re-validation). Pure code, no network.
//
// PRIVACY: order exports contain shoppers' names, phones and addresses. We only ever read the
// columns below; nothing else leaves the browser, and the original orders file is NOT stored.

import { parseDay, parseNumber } from "../experiments/results.ts";

export type Kind = "shop_orders" | "ad_spend";

export const ORDER_FIELDS = [
  { key: "order_id", label: "Order ID", required: true },
  { key: "created", label: "Order date (created time)", required: true },
  { key: "status", label: "Order status", required: false },
  { key: "product_name", label: "Product name", required: true },
  { key: "sku", label: "Seller SKU", required: false },
  { key: "quantity", label: "Quantity", required: true },
  { key: "gross", label: "Item subtotal before discount ($)", required: false },
  { key: "seller_discount", label: "Seller discount ($)", required: false },
  { key: "net", label: "Item subtotal after discount ($)", required: false },
  { key: "refund", label: "Refund amount ($)", required: false },
] as const;
export const AD_FIELDS = [
  { key: "day", label: "Date / day", required: true },
  { key: "campaign", label: "Campaign name", required: false },
  { key: "spend", label: "Cost / spend ($)", required: true },
  { key: "impressions", label: "Impressions", required: false },
  { key: "clicks", label: "Clicks", required: false },
  { key: "conversions", label: "Purchases / orders", required: false },
  { key: "gmv", label: "Sales value ($)", required: false },
] as const;
export type OrderField = (typeof ORDER_FIELDS)[number]["key"];
export type AdField = (typeof AD_FIELDS)[number]["key"];
export type ColumnMap = Record<string, string | undefined>;

export const MAX_COMMERCE_ROWS = 20000;
export const MAX_COMMERCE_FILE_BYTES = 10 * 1024 * 1024;

const HINTS: Record<string, string[]> = {
  order_id: ["orderid", "orderno", "ordernumber", "order"],
  created: ["createdtime", "ordercreatedtime", "createtime", "orderdate", "paidtime", "date"],
  status: ["orderstatus", "status", "ordersubstatus"],
  product_name: ["productname", "itemname", "producttitle", "product"],
  sku: ["sellersku", "skuid", "sku"],
  quantity: ["quantity", "qty", "units", "itemquantity"],
  gross: ["skusubtotalbeforediscount", "subtotalbeforediscount", "originalprice", "skuunitoriginalprice"],
  seller_discount: ["skusellerdiscount", "sellerdiscount"],
  net: ["skusubtotalafterdiscount", "subtotalafterdiscount", "itemsubtotal", "netsales"],
  refund: ["orderrefundamount", "refundamount", "refund"],
  day: ["date", "day", "byday", "bydate", "bydays", "stattimeday", "time"],
  campaign: ["campaignname", "campaign"],
  spend: ["cost", "spend", "totalcost", "amountspent"],
  impressions: ["impressions", "impression"],
  clicks: ["clicksdestination", "clicks", "clicksall"],
  conversions: ["purchases", "completepayment", "conversions", "orders", "shoporders"],
  gmv: ["grossrevenue", "totalcompletepaymentvalue", "purchasevalue", "gmv", "revenue"],
};
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

export function guessColumns(headers: string[], kind: Kind): ColumnMap {
  const fields = kind === "shop_orders" ? ORDER_FIELDS : AD_FIELDS;
  const map: ColumnMap = {};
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

/** "10/19/2026 8:12:33 PM", "2026-10-19T20:12:33Z", "2026-10-19" -> "2026-10-19". */
export function dayOf(raw: unknown): string | null {
  const s = String(raw ?? "").trim().split(/[ T]/)[0];
  return parseDay(s);
}

const money = (v: unknown) => {
  const n = parseNumber(v);
  return n === null || Number.isNaN(n) ? null : Math.round(n * 100) / 100;
};

export type OrderLine = {
  order_ref: string; line_no: number; order_date: string; status: OrderStatus; product_name: string;
  sku: string | null; quantity: number; net_sales: number; refund: number;
};
export type OrderStatus = "completed" | "cancelled" | "refunded" | "open";

export function statusOf(raw: unknown): OrderStatus {
  const s = String(raw ?? "").toLowerCase();
  if (/cancel/.test(s)) return "cancelled";
  if (/refund|return/.test(s)) return "refunded";
  if (/unpaid/.test(s)) return "open";
  return "completed"; // shipped, delivered, completed, awaiting shipment: the sale happened
}

export function normalizeOrders(records: Record<string, string>[], map: ColumnMap) {
  const get = (r: Record<string, string>, f: OrderField) => (map[f] ? r[map[f] as string] : undefined);
  const lines: OrderLine[] = [];
  const skipped: { row: number; reason: string }[] = [];
  const lineCount = new Map<string, number>();
  const refunded = new Set<string>();
  records.forEach((r, i) => {
    const row = i + 2;
    const order = String(get(r, "order_id") ?? "").trim().replace(/^'/, "");
    if (!order) return skipped.push({ row, reason: "No order ID." });
    const day = dayOf(get(r, "created"));
    if (!day) return skipped.push({ row, reason: "No readable order date." });
    const name = String(get(r, "product_name") ?? "").trim();
    if (!name) return skipped.push({ row, reason: "No product name." });
    const q = parseNumber(get(r, "quantity"));
    if (q === null || Number.isNaN(q) || q < 0 || !Number.isInteger(q)) return skipped.push({ row, reason: "Quantity isn't a whole number." });
    const gross = money(get(r, "gross"));
    const disc = money(get(r, "seller_discount")) ?? 0;
    const after = money(get(r, "net"));
    // What the seller earns before fees: subtotal before discounts minus the seller's own discount
    // (TikTok-funded discounts don't reduce the seller's revenue). Fallback: subtotal after discount.
    const net = gross !== null ? Math.max(0, gross - disc) : after;
    if (net === null) return skipped.push({ row, reason: "No sales amount (map a subtotal column)." });
    const n = (lineCount.get(order) ?? 0) + 1;
    lineCount.set(order, n);
    // Order-level refund: count it once per order, on its first line.
    let refund = 0;
    if (!refunded.has(order)) { refund = money(get(r, "refund")) ?? 0; refunded.add(order); }
    lines.push({
      order_ref: order.slice(0, 80), line_no: n, order_date: day, status: statusOf(get(r, "status")),
      product_name: name.slice(0, 300), sku: (String(get(r, "sku") ?? "").trim() || null)?.slice(0, 100) ?? null,
      quantity: q, net_sales: net, refund: Math.max(0, refund),
    });
  });
  return { lines, skipped };
}

export type AdDay = { day: string; campaign: string; spend: number; impressions: number | null; clicks: number | null; conversions: number | null; gmv: number | null };

export function normalizeAds(records: Record<string, string>[], map: ColumnMap) {
  const get = (r: Record<string, string>, f: AdField) => (map[f] ? r[map[f] as string] : undefined);
  const byKey = new Map<string, AdDay>();
  const skipped: { row: number; reason: string }[] = [];
  const count = (v: unknown) => { const n = parseNumber(v); return n === null || Number.isNaN(n) || n < 0 ? null : Math.round(n); };
  records.forEach((r, i) => {
    const row = i + 2;
    const campaign = String(get(r, "campaign") ?? "").trim() || "(all campaigns)";
    if (/^total/i.test(campaign)) return;
    const day = dayOf(get(r, "day"));
    if (!day) return skipped.push({ row, reason: "No readable date. Export by day." });
    const spend = money(get(r, "spend"));
    if (spend === null || spend < 0) return skipped.push({ row, reason: "Cost isn't a number." });
    const k = `${day}|${campaign}`;
    const prev = byKey.get(k);
    const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
    const cur: AdDay = { day, campaign: campaign.slice(0, 200), spend, impressions: count(get(r, "impressions")), clicks: count(get(r, "clicks")), conversions: count(get(r, "conversions")), gmv: money(get(r, "gmv")) };
    byKey.set(k, prev ? {
      ...prev, spend: Math.round((prev.spend + cur.spend) * 100) / 100, impressions: add(prev.impressions, cur.impressions),
      clicks: add(prev.clicks, cur.clicks), conversions: add(prev.conversions, cur.conversions), gmv: add(prev.gmv, cur.gmv),
    } : cur);
  });
  return { days: [...byKey.values()].sort((a, b) => a.day.localeCompare(b.day)), skipped };
}

/** Kitchen-side re-checks of what the browser sent. */
export function validOrderLines(input: unknown): OrderLine[] {
  if (!Array.isArray(input)) return [];
  return input.filter((x): x is OrderLine => {
    if (!x || typeof x !== "object") return false;
    const r = x as Record<string, unknown>;
    return typeof r.order_ref === "string" && r.order_ref.length > 0 && r.order_ref.length <= 80 &&
      Number.isInteger(r.line_no) && (r.line_no as number) > 0 &&
      typeof r.order_date === "string" && parseDay(r.order_date) === r.order_date &&
      ["completed", "cancelled", "refunded", "open"].includes(r.status as string) &&
      typeof r.product_name === "string" && r.product_name.length > 0 && r.product_name.length <= 300 &&
      (r.sku === null || (typeof r.sku === "string" && r.sku.length <= 100)) &&
      Number.isInteger(r.quantity) && (r.quantity as number) >= 0 && (r.quantity as number) < 1e6 &&
      typeof r.net_sales === "number" && r.net_sales >= 0 && r.net_sales < 1e8 &&
      typeof r.refund === "number" && r.refund >= 0 && r.refund < 1e8;
  });
}
export function validAdDays(input: unknown): AdDay[] {
  if (!Array.isArray(input)) return [];
  const okInt = (v: unknown) => v === null || v === undefined || (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e12);
  return input.filter((x): x is AdDay => {
    if (!x || typeof x !== "object") return false;
    const r = x as Record<string, unknown>;
    return typeof r.day === "string" && parseDay(r.day) === r.day && typeof r.campaign === "string" && r.campaign.length > 0 && r.campaign.length <= 200 &&
      typeof r.spend === "number" && r.spend >= 0 && r.spend < 1e9 && okInt(r.impressions) && okInt(r.clicks) && okInt(r.conversions) &&
      (r.gmv === null || r.gmv === undefined || (typeof r.gmv === "number" && r.gmv >= 0 && r.gmv < 1e10));
  });
}

/** Match an order line to a Meravo product by name (longest product name contained wins). */
export function matchProduct(lineName: string, products: { id: string; name: string }[]): string | null {
  const n = lineName.toLowerCase().replace(/\s+/g, " ").trim();
  let best: { id: string; len: number } | null = null;
  for (const p of products) {
    const pn = p.name.toLowerCase().replace(/\s+/g, " ").trim();
    if (pn.length >= 3 && n.includes(pn) && (!best || pn.length > best.len)) best = { id: p.id, len: pn.length };
  }
  return best?.id ?? null;
}

// ---------------------------------------------------------------------------
// The money maths for the dashboard (all in dollars)
// ---------------------------------------------------------------------------
export type DayTotals = { day: string; orders: number; units: number; net_sales: number; refunds: number; cogs: number; cogs_missing_units: number; ad_spend: number; ad_gmv: number };
export type Economics = {
  net_sales: number; refunds: number; fees: number; cogs: number; ad_spend: number; contribution: number;
  margin: number | null; roas: number | null; ad_roas: number | null; orders: number; units: number; cogs_missing_units: number;
};

export function economics(days: DayTotals[], feePct: number | null): Economics {
  const sum = (k: keyof DayTotals) => days.reduce((s, d) => s + Number(d[k]), 0);
  const net = sum("net_sales"), refunds = sum("refunds"), cogs = sum("cogs"), ads = sum("ad_spend"), adGmv = sum("ad_gmv");
  const fees = Math.max(0, (net - refunds) * ((feePct ?? 0) / 100));
  const contribution = net - refunds - fees - cogs - ads;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    net_sales: r2(net), refunds: r2(refunds), fees: r2(fees), cogs: r2(cogs), ad_spend: r2(ads), contribution: r2(contribution),
    margin: net - refunds > 0 ? contribution / (net - refunds) : null,
    roas: ads > 0 ? (net - refunds) / ads : null,
    ad_roas: ads > 0 && adGmv > 0 ? adGmv / ads : null,
    orders: sum("orders"), units: sum("units"), cogs_missing_units: sum("cogs_missing_units"),
  };
}
