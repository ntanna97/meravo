// Synthetic feeds for the measurement skills (batch 2). Same idea as synth.ts: deterministic per brand,
// shaped like the real exports, with known answers planted.
import type { Row } from "./types.ts";
import { rng } from "./synth.ts";

export const PLANTED_MEASURE = {
  saturated: "Meta Retargeting",
  headroom: ["Google Search", "Meta Prospecting"],
  testing: "TikTok Ads",
  firstTouchHeavy: "Meta Prospecting",
  lastTouchHeavy: "Google Search",
  checkoutLeak: { source: "Meta Ads", device: "Mobile" },
  lagFast: { source: "Meta Ads", window: 7 },
  lagSlow: { source: "Google Search", window: 60 },
  winningTest: "Hook: texture close-up vs founder story",
  underpowered: "Landing page headline: benefit vs ingredient",
  simpson: "Free shipping threshold $35 vs $50",
} as const;

// True daily response: platform revenue = beta × spend^elasticity (per day), before seasonality and noise.
export const CHANNELS = [
  { name: "Google Search", spend: 900, roas: 2.2, e: 0.85, aov: 54, start: 0 },
  { name: "Google PMax", spend: 400, roas: 1.6, e: 0.55, aov: 52, start: 0 },
  { name: "Meta Prospecting", spend: 730, roas: 2.0, e: 0.9, aov: 55, start: 0 },
  { name: "Meta Retargeting", spend: 260, roas: 2.8, e: 0.25, aov: 58, start: 0 },
  { name: "TikTok Ads", spend: 300, roas: 1.5, e: 0.75, aov: 48, start: 345 },
] as const;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Calendar seasonality for ecommerce beauty: BFCM and December up, January down. */
export function season(d: Date) {
  const m = d.getUTCMonth(), day = d.getUTCDate();
  if (m === 10 && day >= 20) return 1.35;
  if (m === 10 && day >= 1) return 1.08;
  if (m === 11 && day <= 20) return 1.22;
  if (m === 11) return 0.95;
  if (m === 0) return 0.8;
  if (m === 1) return 0.9;
  return 1;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function synthesizeMeasure(orgId: string, today = new Date()): Record<string, Row[]> {
  const r = rng(hash(orgId + ":measure"));
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const DAYS = 420;
  const days: Date[] = [];
  for (let i = DAYS - 1; i >= 0; i--) days.push(new Date(end.getTime() - i * 86_400_000));
  const out: Record<string, Row[]> = { channel_daily: [], store_daily: [] };

  // Spend wanders (so curves can be fitted) around each channel's level.
  const walk = CHANNELS.map(() => 1);
  days.forEach((day, i) => {
    let paid = 0;
    CHANNELS.forEach((c, k) => {
      if (i < c.start) return;
      walk[k] = Math.max(0.55, Math.min(1.6, walk[k] * (0.94 + r() * 0.12) + (1 - walk[k]) * 0.05));
      const spend = c.spend * walk[k] * (0.85 + 0.3 * r());
      const beta = (c.roas * c.spend) / Math.pow(c.spend, c.e);
      const s = season(day);
      const rev = beta * Math.pow(spend, c.e) * s * Math.exp((r() - 0.5) * 0.3);
      const cpm = (c.name.startsWith("Google") ? 30 : c.name === "Meta Retargeting" ? 24 : 14) * (s > 1.1 ? 1.25 : 1);
      const impressions = Math.round((spend / cpm) * 1000);
      const clicks = Math.round(impressions * (c.name === "Google Search" ? 0.05 : 0.011));
      const conv = Math.max(0, Math.round(rev / c.aov));
      out.channel_daily.push({ date: iso(day), channel: c.name, spend: r2(spend), impressions, clicks, conversions: conv, revenue: r2(rev) });
      paid += rev;
    });
    const organic = 9000 * season(day) * (1 + i / DAYS * 0.15) * (0.9 + r() * 0.2);
    const revenue = organic + paid * 0.72;
    out.store_daily.push({ date: iso(day), revenue: r2(revenue), orders: Math.round(revenue / 53), new_customer_revenue: r2(revenue * (0.5 + r() * 0.1)) });
  });

  // Conversion paths (GA4 "Conversion paths" export, last 90 days)
  const PATHS: [string, number, number, number, string][] = [
    // path, conversions, AOV, avg days, segment
    ["Meta Prospecting > Google Search", 640, 56, 6, "New"],
    ["Meta Prospecting > Meta Retargeting > Google Search", 410, 58, 9, "New"],
    ["Google Search", 520, 52, 0.5, "New"],
    ["Google Search", 380, 50, 0.3, "Returning"],
    ["Meta Prospecting", 260, 54, 1.5, "New"],
    ["Meta Prospecting > Email > Google Search", 290, 62, 14, "New"],
    ["TikTok Ads > Google Search", 170, 49, 5, "New"],
    ["TikTok Ads > Meta Retargeting", 90, 48, 4, "New"],
    ["Google PMax", 310, 51, 1, "New"],
    ["Google PMax", 220, 50, 0.5, "Returning"],
    ["Email", 450, 47, 0.2, "Returning"],
    ["Email > Google Search", 260, 49, 2, "Returning"],
    ["Organic Social > Meta Prospecting > Google Search", 150, 57, 11, "New"],
    ["Meta Retargeting", 140, 58, 2, "Returning"],
    ["Organic Social > Google Search", 120, 53, 4, "New"],
    ["Meta Prospecting > Google PMax", 110, 55, 7, "New"],
  ];
  out.conversion_paths = PATHS.map(([path, c, aov, dd, seg]) => {
    const conversions = Math.round(c * (0.9 + r() * 0.2));
    return { path, conversions, revenue: r2(conversions * aov * (0.95 + r() * 0.1)), days: r2(dd * (0.85 + r() * 0.3)), segment: seg };
  });

  // Funnel by traffic source × device (GA4 funnel exploration, last 30 days)
  out.funnel = [];
  for (const [source, sessions, pv, atc, co, buy] of [
    ["Google Ads", 52000, 0.62, 0.11, 0.55, 0.62],
    ["Meta Ads", 61000, 0.48, 0.08, 0.5, 0.6],
    ["TikTok Ads", 24000, 0.41, 0.06, 0.45, 0.55],
    ["Email", 18000, 0.7, 0.16, 0.62, 0.7],
  ] as [string, number, number, number, number, number][]) {
    for (const [device, share] of [["Mobile", 0.72], ["Desktop", 0.28]] as [string, number][]) {
      const s = Math.round(sessions * share);
      const views = Math.round(s * pv);
      const cart = Math.round(views * atc * (device === "Desktop" ? 1.1 : 1) / pv * 0.62);
      const leak = source === PLANTED_MEASURE.checkoutLeak.source && device === PLANTED_MEASURE.checkoutLeak.device ? 0.45 : 1;
      const checkout = Math.round(cart * co * (device === "Desktop" ? 1.1 : 1));
      const purchases = Math.round(checkout * buy * leak * (device === "Desktop" ? 1.08 : 1));
      out.funnel.push({ source, device, sessions: s, product_views: views, add_to_cart: cart, checkout: checkout, purchases });
    }
  }

  // Conversion lag by first-visit source (GA4 / Meta "days to purchase")
  const BUCKETS = ["0", "1", "2-3", "4-7", "8-14", "15-30", "31-60"];
  const LAG: Record<string, number[]> = {
    "Meta Ads": [0.33, 0.18, 0.16, 0.14, 0.09, 0.06, 0.04],
    "Google Search": [0.18, 0.08, 0.09, 0.12, 0.14, 0.17, 0.22],
    "TikTok Ads": [0.36, 0.2, 0.15, 0.13, 0.08, 0.05, 0.03],
  };
  const BUCKET_SPEND = [0.08, 0.08, 0.12, 0.18, 0.2, 0.22, 0.12];
  out.conversion_lag = [];
  for (const [source, shares] of Object.entries(LAG)) {
    const total = source === "Google Search" ? 1400 : source === "Meta Ads" ? 1800 : 600;
    shares.forEach((s, i) => out.conversion_lag.push({
      source, bucket: BUCKETS[i], conversions: Math.round(total * s * (0.92 + r() * 0.16)),
      spend: r2(total * 0.2 * 9 * BUCKET_SPEND[i]), current_window: 30,
    }));
  }

  // A/B tests
  const T = (test: string, hypothesis: string, metric: string, start: string, endd: string, rows: [string, string, number, number, number][]) =>
    rows.map(([variant, segment, users, conv, rev]) => ({ test, variant, segment, users, conversions: conv, revenue: rev, start, end: endd, hypothesis, metric }));
  const daysAgo = (n: number) => iso(new Date(end.getTime() - n * 86_400_000));
  out.experiments = [
    ...T(PLANTED_MEASURE.winningTest, "A close-up of the serum's texture stops the scroll better than the founder talking.", "Purchase rate", daysAgo(30), daysAgo(2), [
      ["Control", "All", 41200, 865, 46700], ["Variant B", "All", 41050, 1026, 55400],
      ["Control", "Mobile", 33100, 662, 35700], ["Variant B", "Mobile", 32900, 806, 43500],
      ["Control", "Desktop", 8100, 203, 11000], ["Variant B", "Desktop", 8150, 220, 11900],
    ]),
    ...T(PLANTED_MEASURE.underpowered, "Leading with the benefit (\"brighter skin in 2 weeks\") converts better than the ingredient.", "Purchase rate", daysAgo(9), daysAgo(0), [
      ["Control", "All", 3100, 93, 4900], ["Variant B", "All", 3080, 108, 5700],
      ["Control", "Mobile", 2300, 64, 3400], ["Variant B", "Mobile", 2290, 77, 4100],
      ["Control", "Desktop", 800, 29, 1500], ["Variant B", "Desktop", 790, 31, 1600],
    ]),
    ...T(PLANTED_MEASURE.simpson, "A lower free-shipping threshold raises orders without hurting basket size.", "Purchase rate", daysAgo(28), daysAgo(1), [
      ["Control", "All", 20000, 700, 38500], ["Variant B", "All", 20000, 690, 33100],
      ["Control", "Mobile", 16000, 480, 25900], ["Variant B", "Mobile", 12000, 384, 18800],
      ["Control", "Desktop", 4000, 220, 12600], ["Variant B", "Desktop", 8000, 306, 14300],
    ]),
  ];
  return out;
}
