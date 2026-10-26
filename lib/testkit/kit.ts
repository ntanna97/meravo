// Step 51: test kit. Builds TEST files in the exact shape of TikTok Shop / TikTok Ads exports, using a brand's REAL
// public library videos and REAL product names, with made-up sales. Lets every "sold" step (weekly briefs, economics,
// test results, prediction check, creator results) run end to end without client data. Pure, seeded (same input →
// same files), unit-tested against Meravo's own file readers. Every file says TEST in its name; no shopper details.

export type KitVideo = { external_id: string; author_handle: string | null; caption: string | null; posted_at: string | null; views: number | null; hook_type: string | null };
export type KitProduct = { name: string; price_cents: number | null; sku?: string | null };
export type KitExperiment = { code: string; start_date: string | null; days: number | null };

/** A hidden "truth" so the score has something real to find: these hooks sell more (or less) per view. */
export const HIDDEN_EFFECT: Record<string, number> = {
  before_after: 1.8, problem_callout: 1.4, social_proof: 1.25, tutorial_promise: 1.1,
  question: 0.9, pov: 0.85, trend_sound: 0.6, storytime: 0.75,
};
const BASE_GMV_PER_1K = 6; // dollars of sales per 1,000 views for an "average" video

/** Small seeded random generator (same seed → same numbers). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const seedOf = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const cell = (v: string | number) => {
  const s = String(v);
  // Never start a cell with a formula character; quote when needed.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
const money = (n: number) => `$${n.toFixed(2)}`;
const dayMs = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** TikTok Shop's US date style: 10/12/2026 6:00:00 PM */
const usTime = (ms: number) => {
  const d = new Date(ms);
  const h = d.getUTCHours();
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()} ${((h + 11) % 12) + 1}:${String(d.getUTCMinutes()).padStart(2, "0")}:00 ${h < 12 ? "AM" : "PM"}`;
};
const priceOf = (p: KitProduct) => (p.price_cents && p.price_cents > 0 ? p.price_cents / 100 : 24);

/**
 * TikTok Shop "video performance" export: the brand's real library videos (+ any creator posts recorded for its ideas),
 * each with made-up sales = views × base × hidden hook effect × noise. Posts get a healthy result so the prediction
 * check has something to show.
 */
export function shopVideosCsv(videos: KitVideo[], products: KitProduct[], postIds: string[], seed: number, todayMs: number): string {
  const r = rng(seed);
  const rows: (string | number)[][] = [["Video ID", "Creator username", "Post time", "Video title", "Product name", "Video views", "Video GMV", "Video orders"]];
  const names = products.length ? products : [{ name: "Test product", price_cents: 2400 }];
  const seen = new Set<string>();
  const add = (id: string, creator: string, posted: number, title: string, views: number, effect: number) => {
    if (seen.has(id)) return;
    seen.add(id);
    const p = names[Math.floor(r() * names.length)];
    const gmv = (views / 1000) * BASE_GMV_PER_1K * effect * (0.6 + r() * 0.8);
    const orders = Math.max(0, Math.round(gmv / priceOf(p)));
    rows.push([id, creator, usTime(posted), title.replace(/\s+/g, " ").slice(0, 120), p.name, views, money(orders * priceOf(p)), orders]);
  };
  for (const v of videos) {
    if (!/^\d{15,25}$/.test(v.external_id)) continue;
    const posted = v.posted_at && !Number.isNaN(Date.parse(v.posted_at)) ? Date.parse(v.posted_at) : todayMs - Math.floor(r() * 60) * dayMs;
    // Shop views are a slice of public views (not every viewer saw the product link).
    const views = Math.max(500, Math.round((v.views ?? 20_000) * (0.05 + r() * 0.25)));
    add(v.external_id, v.author_handle ?? `creator_${Math.floor(r() * 90)}`, posted, v.caption ?? "Test video", views, HIDDEN_EFFECT[v.hook_type ?? ""] ?? 1);
  }
  for (const id of postIds) if (/^\d{8,25}$/.test(id)) add(id, "your_test_creator", todayMs - 10 * dayMs, "Creator post for an approved idea (test)", 25_000 + Math.floor(r() * 30_000), 1.5);
  return csv(rows);
}

/** TikTok Shop orders export for the last `days` days. No buyer names, usernames, phones or addresses. */
export function ordersCsv(products: KitProduct[], days: number, seed: number, todayMs: number): string {
  const r = rng(seed + 1);
  const rows: (string | number)[][] = [["Order ID", "Order Status", "Seller SKU", "Product Name", "Variation", "Quantity", "SKU Subtotal Before Discount", "SKU Seller Discount", "SKU Platform Discount", "SKU Subtotal After Discount", "Order Refund Amount", "Created Time"]];
  const list = products.length ? products : [{ name: "Test product", price_cents: 2400 }];
  let n = 0;
  for (let d = days; d >= 1; d--) {
    const perDay = 3 + Math.floor(r() * 9);
    for (let i = 0; i < perDay; i++) {
      const p = list[Math.floor(r() * list.length)];
      const qty = r() < 0.8 ? 1 : 2;
      const gross = priceOf(p) * qty;
      const disc = r() < 0.3 ? Math.round(gross * 0.1 * 100) / 100 : 0;
      const status = r() < 0.05 ? "Cancelled" : r() < 0.6 ? "Completed" : "Shipped";
      const refund = status !== "Cancelled" && r() < 0.04 ? gross - disc : 0;
      const at = todayMs - d * dayMs + Math.floor(r() * 20) * 3_600_000;
      n++;
      rows.push([`9770${String(seed % 10_000).padStart(4, "0")}${String(n).padStart(6, "0")}`, status, p.sku ?? "", p.name, "", qty, gross.toFixed(2), disc.toFixed(2), "0.00", (gross - disc).toFixed(2), refund.toFixed(2), usTime(at)]);
    }
  }
  return csv(rows);
}

/** TikTok Ads spend export (two campaigns, last `days` days). */
export function adSpendCsv(days: number, seed: number, todayMs: number): string {
  const r = rng(seed + 2);
  const rows: (string | number)[][] = [["Campaign name", "By Day", "Cost", "Impressions", "Clicks (destination)", "Purchases", "Gross revenue"]];
  for (const name of ["TEST Prospecting", "TEST Retargeting"]) {
    for (let d = days; d >= 1; d--) {
      const cost = 20 + r() * 40;
      const impr = Math.round(cost * (110 + r() * 60));
      const clicks = Math.round(impr * (0.008 + r() * 0.01));
      const purchases = Math.round(clicks * (0.02 + r() * 0.05));
      rows.push([name, ymd(todayMs - d * dayMs), money(cost), impr, clicks, purchases, money(purchases * (22 + r() * 10))]);
    }
  }
  return csv(rows);
}

/** TikTok Ads report for an approved A/B test (ad groups MRV-XXXXXX-A / -B), B a little better than A. */
export function adsTestCsv(exp: KitExperiment, seed: number, todayMs: number): string {
  const r = rng(seed + 3);
  const rows: (string | number)[][] = [["Ad group name", "By Day", "Cost", "Impressions", "Clicks (destination)", "2-second video views", "Adds to cart", "Purchases", "Gross revenue"]];
  const days = Math.max(3, Math.min(exp.days ?? 7, 21));
  const start = exp.start_date && !Number.isNaN(Date.parse(exp.start_date)) ? Math.min(Date.parse(`${exp.start_date}T00:00:00Z`), todayMs - days * dayMs) : todayMs - days * dayMs;
  for (let d = 0; d < days; d++) {
    for (const [v, lift] of [["A", 1], ["B", 1.25]] as const) {
      const cost = 45 + r() * 10;
      const impr = Math.round(cost * (115 + r() * 20));
      const clicks = Math.round(impr * 0.011 * lift * (0.9 + r() * 0.2));
      const views2s = Math.round(impr * 0.27 * (0.9 + r() * 0.2));
      const carts = Math.round(clicks * 0.09);
      const purchases = Math.max(0, Math.round(clicks * 0.03 * lift * (0.7 + r() * 0.6)));
      rows.push([`${exp.code}-${v}`, ymd(start + d * dayMs), money(cost), impr, clicks, views2s, carts, purchases, money(purchases * 28)]);
    }
  }
  return csv(rows);
}

/** Amazon Business Report (by child item) for the last 30 days: one row per product, made-up units and sessions. */
export function amazonSalesCsv(products: KitProduct[], seed: number): string {
  const r = rng(seed + 4);
  const rows: (string | number)[][] = [["(Parent) ASIN", "(Child) ASIN", "Title", "SKU", "Sessions - Total", "Units Ordered", "Ordered Product Sales", "Total Order Items"]];
  products.forEach((p, i) => {
    const units = Math.round(20 + r() * 600 * (i === 0 ? 1.5 : 1));
    const sessions = Math.round(units / (0.06 + r() * 0.1));
    const asin = `B0TEST${String(i).padStart(4, "0")}`;
    rows.push(["B0TESTPARE", asin, p.name, p.sku ?? `TEST-${i + 1}`, sessions, units, money(units * priceOf(p) * (0.9 + r() * 0.1)), units]);
  });
  return csv(rows);
}

/** Shopify orders export for the last `days` days (only the columns Meravo reads; no shopper details). */
export function shopifyOrdersCsv(products: KitProduct[], days: number, seed: number, todayMs: number): string {
  const r = rng(seed + 5);
  const rows: (string | number)[][] = [["Name", "Financial Status", "Created at", "Lineitem quantity", "Lineitem name", "Lineitem price", "Lineitem sku", "Cancelled at"]];
  const list = products.length ? products : [{ name: "Test product", price_cents: 2400 }];
  let n = 1000;
  for (let d = days; d >= 1; d--) {
    for (let i = 0, per = Math.floor(r() * 6); i < per; i++) {
      const p = list[Math.floor(r() * list.length)];
      const at = new Date(todayMs - d * dayMs).toISOString().slice(0, 10);
      const fin = r() < 0.05 ? "refunded" : "paid";
      rows.push([`#TEST${n++}`, fin, `${at} 12:00:00 -0400`, r() < 0.85 ? 1 : 2, p.name, priceOf(p).toFixed(2), p.sku ?? "", r() < 0.03 ? `${at} 13:00:00 -0400` : ""]);
    }
  }
  return csv(rows);
}

export const KIT_FILES = {
  "shop-videos": { label: "TikTok Shop video performance", upload: "Weekly briefs → upload", file: "TEST-tiktok-shop-videos.csv" },
  orders: { label: "TikTok Shop orders (60 days)", upload: "Economics → upload orders", file: "TEST-tiktok-shop-orders.csv" },
  "ad-spend": { label: "TikTok Ads spend (60 days)", upload: "Economics → upload ad spend", file: "TEST-tiktok-ads-spend.csv" },
  "ads-test": { label: "TikTok Ads report for an approved test", upload: "Tests → your test → upload report", file: "TEST-tiktok-ads-report.csv" },
  "amazon-sales": { label: "Amazon Business Report (last 30 days)", upload: "SKU priority → Amazon sales (enter the last 30 days)", file: "TEST-amazon-business-report.csv" },
  "dtc-sales": { label: "Shopify orders (90 days)", upload: "SKU priority → Website sales", file: "TEST-shopify-orders.csv" },
} as const;
export type KitFile = keyof typeof KIT_FILES;
