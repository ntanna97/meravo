// Synthetic ad account for a brand: 90 days of Google + Meta data in the platforms' export shapes,
// with known problems planted so every skill has something real to find. Deterministic per brand.
// The planted answers are listed in PLANTED so tests (and Neil) can check the skills find them.

import type { Row } from "./types.ts";

export const PLANTED = {
  cpcSpike: { campaign: "NB | Vitamin C Serum | Search", daysAgo: 3, factor: 1.55 },
  convDrop: { campaign: "PMax | All products", daysAgo: 2, factor: 0.3 },
  wasteCampaign: "NB | Generic Skincare | Search",
  wasteNgrams: ["diy", "free", "jobs", "reddit", "side effects"],
  miningTerms: ["vitamin c serum for dark spots", "fragrance free moisturizer for sensitive skin", "best niacinamide serum for oily skin"],
  cannibalized: ["vitamin c serum", "moisturizer for sensitive skin"],
  fatiguedAds: ["Serum texture UGC", "Before/after carousel"],
  overlapPair: ["Interests | Skincare lovers", "LAL 1% | Purchasers"],
  overpacing: "PMax | All products",
  budgetLimited: "NB | Moisturizer | Search",
  badGeos: ["Texas", "Florida"],
  goodGeos: ["California", "New York"],
  weakDevice: { campaign: "NB | Vitamin C Serum | Search", device: "Mobile" },
  deadHours: [1, 2, 3, 4, 5],
} as const;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const r2 = (x: number) => Math.round(x * 100) / 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DOW_LIFT = [1.08, 0.94, 0.96, 0.98, 1.0, 1.04, 1.1];
const pois = (r: () => number, mean: number) => Math.max(0, Math.round(mean + Math.sqrt(Math.max(mean, 0)) * (r() + r() + r() - 1.5) * 1.4));

export type Synth = Record<string, Row[]>;

type GCamp = {
  name: string; type: string; bid: string; cost: number; cpc: number; cvr: number; aov: number;
  targetCpa?: number; is: number; lostBudget: number;
};
const G_CAMPAIGNS: GCamp[] = [
  { name: "Brand | Search", type: "Search", bid: "Manual CPC", cost: 120, cpc: 0.9, cvr: 0.12, aov: 58, is: 0.91, lostBudget: 0.02 },
  { name: "NB | Vitamin C Serum | Search", type: "Search", bid: "Maximize conversions", cost: 260, cpc: 2.1, cvr: 0.045, aov: 54, is: 0.46, lostBudget: 0.08 },
  { name: "NB | Moisturizer | Search", type: "Search", bid: "Target CPA", targetCpa: 45, cost: 180, cpc: 1.8, cvr: 0.05, aov: 50, is: 0.38, lostBudget: 0.36 },
  { name: "NB | Generic Skincare | Search", type: "Search", bid: "Maximize clicks", cost: 210, cpc: 1.6, cvr: 0.009, aov: 45, is: 0.22, lostBudget: 0.04 },
  { name: "PMax | All products", type: "Performance Max", bid: "Target ROAS", cost: 400, cpc: 1.1, cvr: 0.026, aov: 52, is: 0, lostBudget: 0 },
];

type MAd = { name: string; start: number; ctr: number; fatigue: boolean };
type MSet = { campaign: string; objective: string; set: string; cost: number; cpm: number; cvr: number; aov: number; freq: number; ads: MAd[] };
const M_SETS: MSet[] = [
  { campaign: "Prospecting | Advantage+", objective: "Sales", set: "Broad | US 21-54", cost: 350, cpm: 14, cvr: 0.022, aov: 55, freq: 1.4, ads: [
    { name: "Serum texture UGC", start: 89, ctr: 0.014, fatigue: true },
    { name: "Founder story 30s", start: 60, ctr: 0.011, fatigue: false },
    { name: "Glow routine reel", start: 18, ctr: 0.012, fatigue: false },
  ] },
  { campaign: "Prospecting | Audiences", objective: "Sales", set: "Interests | Skincare lovers", cost: 180, cpm: 12, cvr: 0.017, aov: 52, freq: 1.8, ads: [
    { name: "Before/after carousel", start: 85, ctr: 0.013, fatigue: true },
    { name: "Dermatologist explains", start: 40, ctr: 0.010, fatigue: false },
  ] },
  { campaign: "Prospecting | Audiences", objective: "Sales", set: "LAL 1% | Purchasers", cost: 200, cpm: 16, cvr: 0.024, aov: 56, freq: 1.7, ads: [
    { name: "Bestseller bundle static", start: 70, ctr: 0.009, fatigue: false },
    { name: "Glow routine reel", start: 18, ctr: 0.012, fatigue: false },
  ] },
  { campaign: "Retargeting", objective: "Sales", set: "Site visitors 30d", cost: 120, cpm: 22, cvr: 0.045, aov: 58, freq: 3.2, ads: [
    { name: "Reviews montage", start: 75, ctr: 0.015, fatigue: false },
    { name: "Free shipping reminder", start: 50, ctr: 0.012, fatigue: false },
  ] },
  { campaign: "Retargeting", objective: "Sales", set: "Cart abandoners 14d", cost: 60, cpm: 28, cvr: 0.07, aov: 60, freq: 4.6, ads: [
    { name: "Cart reminder 10% off", start: 89, ctr: 0.018, fatigue: false },
  ] },
];

const TERMS: { term: string; camp: number; kw: string; match: string; clicks: number; cvr: number; aov: number }[] = [
  // Brand
  { term: "{brand}", camp: 0, kw: "{brand}", match: "Exact", clicks: 2400, cvr: 0.13, aov: 58 },
  { term: "{brand} serum", camp: 0, kw: "{brand}", match: "Phrase", clicks: 820, cvr: 0.12, aov: 56 },
  { term: "{brand} discount code", camp: 0, kw: "{brand}", match: "Phrase", clicks: 310, cvr: 0.09, aov: 52 },
  // Serum
  { term: "vitamin c serum", camp: 1, kw: "vitamin c serum", match: "Exact", clicks: 3100, cvr: 0.045, aov: 54 },
  { term: "vitamin c serum", camp: 3, kw: "skincare serum", match: "Broad", clicks: 940, cvr: 0.028, aov: 54 },
  { term: "vitamin c serum for dark spots", camp: 1, kw: "vitamin c serum", match: "Phrase", clicks: 980, cvr: 0.072, aov: 56 },
  { term: "best vitamin c serum", camp: 1, kw: "vitamin c serum", match: "Phrase", clicks: 1300, cvr: 0.05, aov: 54 },
  { term: "vitamin c serum side effects", camp: 1, kw: "vitamin c serum", match: "Phrase", clicks: 420, cvr: 0, aov: 0 },
  { term: "diy vitamin c serum", camp: 1, kw: "vitamin c serum", match: "Phrase", clicks: 380, cvr: 0, aov: 0 },
  { term: "how to make vitamin c serum diy", camp: 3, kw: "skincare serum", match: "Broad", clicks: 260, cvr: 0, aov: 0 },
  { term: "best niacinamide serum for oily skin", camp: 3, kw: "skincare serum", match: "Broad", clicks: 610, cvr: 0.061, aov: 50 },
  // Moisturizer
  { term: "moisturizer for sensitive skin", camp: 2, kw: "moisturizer for sensitive skin", match: "Exact", clicks: 1900, cvr: 0.05, aov: 50 },
  { term: "moisturizer for sensitive skin", camp: 3, kw: "moisturizer", match: "Broad", clicks: 720, cvr: 0.031, aov: 50 },
  { term: "fragrance free moisturizer for sensitive skin", camp: 2, kw: "moisturizer for sensitive skin", match: "Phrase", clicks: 760, cvr: 0.078, aov: 52 },
  { term: "cerave moisturizer", camp: 2, kw: "moisturizer for sensitive skin", match: "Phrase", clicks: 540, cvr: 0.004, aov: 40 },
  { term: "free moisturizer samples", camp: 2, kw: "moisturizer for sensitive skin", match: "Phrase", clicks: 290, cvr: 0, aov: 0 },
  // Generic waste
  { term: "skincare", camp: 3, kw: "skincare", match: "Broad", clicks: 2100, cvr: 0.006, aov: 45 },
  { term: "skincare jobs near me", camp: 3, kw: "skincare", match: "Broad", clicks: 520, cvr: 0, aov: 0 },
  { term: "esthetician jobs", camp: 3, kw: "skincare", match: "Broad", clicks: 340, cvr: 0, aov: 0 },
  { term: "skincare routine for men reddit", camp: 3, kw: "skincare", match: "Broad", clicks: 610, cvr: 0, aov: 0 },
  { term: "free skincare samples", camp: 3, kw: "skincare", match: "Broad", clicks: 480, cvr: 0, aov: 0 },
  { term: "what is niacinamide", camp: 3, kw: "skincare serum", match: "Broad", clicks: 700, cvr: 0.002, aov: 40 },
  { term: "skin care products reddit", camp: 3, kw: "skincare", match: "Broad", clicks: 300, cvr: 0, aov: 0 },
  { term: "best skincare for glowing skin", camp: 3, kw: "skincare", match: "Broad", clicks: 880, cvr: 0.018, aov: 46 },
  { term: "hyaluronic acid serum", camp: 3, kw: "skincare serum", match: "Broad", clicks: 650, cvr: 0.03, aov: 48 },
];

const KEYWORDS: { kw: string; match: string; camp: number; ag: string; qs: number; ctr: string; rel: string; lp: string }[] = [
  { kw: "{brand}", match: "Exact", camp: 0, ag: "Brand", qs: 10, ctr: "Above average", rel: "Above average", lp: "Above average" },
  { kw: "vitamin c serum", match: "Exact", camp: 1, ag: "Vitamin C", qs: 6, ctr: "Below average", rel: "Average", lp: "Above average" },
  { kw: "vitamin c serum", match: "Phrase", camp: 1, ag: "Vitamin C broad", qs: 6, ctr: "Below average", rel: "Average", lp: "Above average" },
  { kw: "vitamin c serum", match: "Phrase", camp: 3, ag: "Serums", qs: 4, ctr: "Below average", rel: "Below average", lp: "Average" },
  { kw: "moisturizer for sensitive skin", match: "Exact", camp: 2, ag: "Sensitive", qs: 8, ctr: "Average", rel: "Above average", lp: "Above average" },
  { kw: "moisturizer for sensitive skin", match: "Phrase", camp: 2, ag: "Sensitive", qs: 8, ctr: "Average", rel: "Above average", lp: "Above average" },
  { kw: "moisturizer", match: "Broad", camp: 3, ag: "Moisturizers", qs: 3, ctr: "Below average", rel: "Below average", lp: "Below average" },
  { kw: "skincare", match: "Broad", camp: 3, ag: "Generic", qs: 3, ctr: "Below average", rel: "Average", lp: "Below average" },
  { kw: "skincare serum", match: "Broad", camp: 3, ag: "Serums", qs: 4, ctr: "Average", rel: "Below average", lp: "Below average" },
  { kw: "niacinamide serum", match: "Phrase", camp: 1, ag: "Niacinamide", qs: 7, ctr: "Average", rel: "Above average", lp: "Average" },
  { kw: "dark spot serum", match: "Phrase", camp: 1, ag: "Vitamin C", qs: 5, ctr: "Average", rel: "Below average", lp: "Average" },
];

const STATES: [string, number, number][] = [
  // region, share of spend, ROAS multiplier
  ["California", 0.16, 1.35], ["New York", 0.1, 1.3], ["Texas", 0.13, 0.55], ["Florida", 0.09, 0.62],
  ["Illinois", 0.06, 1.05], ["Pennsylvania", 0.05, 1.0], ["Ohio", 0.04, 0.95], ["Georgia", 0.05, 0.9],
  ["Washington", 0.05, 1.2], ["Massachusetts", 0.04, 1.25], ["New Jersey", 0.05, 1.1], ["Arizona", 0.04, 0.85],
  ["Colorado", 0.04, 1.1], ["Michigan", 0.04, 0.9], ["Alaska", 0.02, 0.3],
];

export function brandWord(orgName: string) {
  const w = orgName.replace(/\(.*?\)/g, "").trim().split(/\s+/).slice(0, 2).join(" ").toLowerCase();
  return w || "glow";
}

/** All synthetic feeds for one brand. `today` anchors the 90-day window (yesterday is the last day). */
export function synthesize(orgId: string, orgName: string, today = new Date()): Synth {
  const r = rng(hash(orgId));
  const brand = brandWord(orgName);
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const days: Date[] = [];
  for (let i = 89; i >= 0; i--) days.push(new Date(end.getTime() - i * 86_400_000));
  const out: Synth = {};

  // Google campaigns by day
  out.google_campaigns = [];
  for (const c of G_CAMPAIGNS) {
    days.forEach((day, i) => {
      const ago = 89 - i;
      const lift = DOW_LIFT[day.getUTCDay()] * (1 + 0.15 * (i / 89));
      let cpc = c.cpc * (0.92 + r() * 0.16);
      let cvr = c.cvr * (0.85 + r() * 0.3);
      let cost = c.cost * lift * (0.9 + r() * 0.2);
      if (c.name === PLANTED.cpcSpike.campaign && ago < PLANTED.cpcSpike.daysAgo) { cpc *= PLANTED.cpcSpike.factor; cost *= 1.25; }
      if (c.name === PLANTED.convDrop.campaign && ago < PLANTED.convDrop.daysAgo) cvr *= PLANTED.convDrop.factor;
      if (c.name === PLANTED.overpacing) cost *= 1.0 + 0.25 * (i / 89);
      const clicks = Math.round(cost / cpc);
      const conv = pois(r, clicks * cvr);
      const ctr = c.type === "Search" ? 0.06 + r() * 0.03 : 0.012 + r() * 0.006;
      out.google_campaigns.push({
        date: iso(day), campaign: c.name, campaign_type: c.type, bid_strategy: c.bid, budget: Math.round(c.cost * 1.1),
        target_cpa: c.targetCpa ?? 0, impressions: Math.round(clicks / ctr), clicks, cost: r2(clicks * cpc), conversions: conv,
        revenue: r2(conv * c.aov * (0.9 + r() * 0.2)), is_share: r2(c.is * 100), lost_budget: r2(c.lostBudget * 100),
        lost_rank: c.type === "Search" ? r2((1 - c.is - c.lostBudget) * 100) : 0,
      });
    });
  }

  // Search terms (90-day totals)
  out.google_search_terms = TERMS.map((s) => {
    const clicks = Math.round(s.clicks * (0.9 + r() * 0.2));
    const camp = G_CAMPAIGNS[s.camp];
    const cpc = camp.cpc * (0.85 + r() * 0.3);
    const conv = s.cvr === 0 ? 0 : pois(r, clicks * s.cvr);
    const term = s.term.replace("{brand}", brand);
    return {
      term, match_type: s.match, campaign: camp.name, ad_group: s.camp === 0 ? "Brand" : s.camp === 1 ? "Vitamin C" : s.camp === 2 ? "Sensitive" : "Generic",
      keyword: s.kw.replace("{brand}", brand), impressions: Math.round(clicks / (0.04 + r() * 0.05)), clicks, cost: r2(clicks * cpc),
      conversions: conv, revenue: r2(conv * s.aov), status: "None",
    };
  });

  // Keywords with Quality Score
  out.google_keywords = KEYWORDS.map((k) => {
    const camp = G_CAMPAIGNS[k.camp];
    const clicks = Math.round((k.camp === 0 ? 3000 : 900) * (0.6 + r() * 0.8));
    const cpc = r2(camp.cpc * (1.6 - k.qs / 10) * (0.9 + r() * 0.2) + 0.2);
    const conv = pois(r, clicks * camp.cvr);
    return {
      keyword: k.kw.replace("{brand}", brand), match_type: k.match, campaign: camp.name, ad_group: k.ag, qs: k.qs, exp_ctr: k.ctr,
      ad_relevance: k.rel, lp_exp: k.lp, cpc, impressions: Math.round(clicks / 0.06), clicks, cost: r2(clicks * cpc), conversions: conv,
      revenue: r2(conv * camp.aov),
    };
  });

  // Meta ads by day
  out.meta_ads = [];
  for (const s of M_SETS) {
    days.forEach((day, i) => {
      const ago = 89 - i;
      const live = s.ads.filter((a) => ago <= a.start);
      if (live.length === 0) return;
      const setCost = s.cost * DOW_LIFT[(day.getUTCDay() + 1) % 7] * (0.9 + r() * 0.2);
      for (const a of live) {
        const age = a.start - ago; // days running
        const late = a.fatigue ? Math.max(0, (age - 55) / 30) : 0; // fatigue builds after ~8 weeks
        const cost = (setCost / live.length) * (a.fatigue ? 1 + late * 0.3 : 1);
        const cpm = s.cpm * (1 + late * 0.45) * (0.93 + r() * 0.14);
        const impressions = Math.round((cost / cpm) * 1000);
        const freq = r2(s.freq * (1 + late * 1.6) * (0.95 + r() * 0.1));
        const ctr = a.ctr * (1 - late * 0.5) * (0.9 + r() * 0.2);
        const clicks = Math.round(impressions * ctr);
        const conv = pois(r, clicks * s.cvr * (1 - late * 0.3));
        out.meta_ads.push({
          date: iso(day), campaign: s.campaign, ad_set: s.set, ad: a.name, objective: s.objective, cost: r2(cost), impressions,
          reach: Math.round(impressions / Math.max(1, freq / 2.2 + 0.55)), frequency: freq, clicks, conversions: conv,
          revenue: r2(conv * s.aov * (0.9 + r() * 0.2)),
        });
      }
    });
  }

  // Audience overlap (pairs)
  const SIZES: Record<string, number> = {
    "Broad | US 21-54": 98_000_000, "Interests | Skincare lovers": 4_200_000, "LAL 1% | Purchasers": 2_300_000,
    "Site visitors 30d": 84_000, "Cart abandoners 14d": 9_500,
  };
  const OVERLAP: [string, string, number][] = [
    ["Interests | Skincare lovers", "LAL 1% | Purchasers", 41],
    ["Broad | US 21-54", "Interests | Skincare lovers", 4.1],
    ["Broad | US 21-54", "LAL 1% | Purchasers", 2.2],
    ["Site visitors 30d", "Cart abandoners 14d", 92],
    ["Interests | Skincare lovers", "Site visitors 30d", 12],
    ["LAL 1% | Purchasers", "Site visitors 30d", 18],
  ];
  out.meta_overlap = OVERLAP.map(([a, b, v]) => ({ a, b, size_a: SIZES[a], size_b: SIZES[b], overlap_pct: v }));

  // Meta by frequency bucket (last 90 days)
  const BUCKETS = ["1", "2", "3", "4", "5", "6-10", "11+"];
  out.meta_frequency = [];
  const campaigns = [...new Set(M_SETS.map((s) => s.campaign))];
  for (const c of campaigns) {
    const retarget = c === "Retargeting";
    const reach0 = retarget ? 60_000 : 900_000;
    BUCKETS.forEach((b, i) => {
      const f = [1, 2, 3, 4, 5, 7.5, 14][i];
      const reach = Math.round(reach0 * Math.pow(retarget ? 0.82 : 0.5, i) * (0.9 + r() * 0.2));
      const impressions = Math.round(reach * f);
      const sat = retarget ? 5 : 3; // where extra exposures stop adding buyers
      const perPerson = (retarget ? 0.004 : 0.00075) * (1 - Math.exp(-f / sat * 1.2));
      const conversions = Math.round(reach * perPerson);
      const cost = r2((impressions / 1000) * (retarget ? 24 : 14));
      out.meta_frequency.push({ campaign: c, objective: "Sales", bucket: b, reach, impressions, cost, conversions });
    });
  }

  // Monthly budgets for the current month
  const month = iso(end).slice(0, 7);
  out.budgets = [
    ...G_CAMPAIGNS.map((c) => ({
      month, platform: "Google Ads", campaign: c.name,
      budget: Math.round(c.cost * 30.4 * (c.name === PLANTED.overpacing ? 0.95 : c.name === PLANTED.budgetLimited ? 1.0 : 1.12) / 100) * 100,
    })),
    ...[...new Set(M_SETS.map((s) => s.campaign))].map((c) => ({
      month, platform: "Meta Ads", campaign: c,
      budget: Math.round(M_SETS.filter((s) => s.campaign === c).reduce((a, s) => a + s.cost, 0) * 30.4 * (c === "Retargeting" ? 1.35 : 1.05) / 100) * 100,
    })),
  ];

  // Device
  out.by_device = [];
  const DEV: [string, number, number][] = [["Mobile", 0.62, 0.8], ["Desktop", 0.33, 1.45], ["Tablet", 0.05, 0.35]];
  for (const c of G_CAMPAIGNS) {
    for (const [dev, share, cvrM] of DEV) {
      const cost = c.cost * 90 * share;
      const clicks = Math.round(cost / (c.cpc * (dev === "Mobile" ? 0.85 : 1.15)));
      const m = c.name === PLANTED.weakDevice.campaign && dev === "Mobile" ? 0.45 : cvrM;
      const conv = pois(r, clicks * c.cvr * m);
      out.by_device.push({ platform: "Google Ads", campaign: c.name, device: dev, cost: r2(cost), impressions: Math.round(clicks / 0.05), clicks, conversions: conv, revenue: r2(conv * c.aov) });
    }
  }
  for (const s of M_SETS) {
    for (const [dev, share, cvrM] of [["Mobile", 0.88, 0.95], ["Desktop", 0.1, 1.4], ["Tablet", 0.02, 0.6]] as [string, number, number][]) {
      const cost = s.cost * 90 * share;
      const impressions = Math.round((cost / s.cpm) * 1000);
      const clicks = Math.round(impressions * 0.011);
      const conv = pois(r, clicks * s.cvr * cvrM);
      out.by_device.push({ platform: "Meta Ads", campaign: s.campaign, device: dev, cost: r2(cost), impressions, clicks, conversions: conv, revenue: r2(conv * s.aov) });
    }
  }

  // Geo
  out.by_geo = [];
  const totals = { "Google Ads": G_CAMPAIGNS.reduce((a, c) => a + c.cost, 0) * 90, "Meta Ads": M_SETS.reduce((a, s) => a + s.cost, 0) * 90 };
  for (const [platform, total] of Object.entries(totals)) {
    for (const [region, share, roasM] of STATES) {
      const cost = total * share * (0.9 + r() * 0.2);
      const clicks = Math.round(cost / (platform === "Google Ads" ? 1.6 : 0.9));
      const roas = (platform === "Google Ads" ? 2.4 : 2.1) * roasM;
      const revenue = cost * roas * (0.92 + r() * 0.16);
      const conversions = Math.round(revenue / 54);
      out.by_geo.push({ platform, region, cost: r2(cost), impressions: clicks * 40, clicks, conversions, revenue: r2(revenue) });
    }
  }

  // Day of week × hour
  out.by_hour = [];
  for (const [platform, total] of Object.entries(totals)) {
    for (let dw = 0; dw < 7; dw++) {
      for (let h = 0; h < 24; h++) {
        const night = h >= 1 && h <= 5;
        const share = (night ? 0.012 : h >= 19 && h <= 22 ? 0.06 : 0.042) * DOW_LIFT[dw];
        const cost = (total / 7) * share * (0.9 + r() * 0.2);
        const clicks = Math.round(cost / (platform === "Google Ads" ? 1.5 : 0.9));
        const cvrBase = platform === "Google Ads" ? 0.035 : 0.02;
        const cvr = cvrBase * (night ? 0.25 : h >= 19 && h <= 22 ? 1.35 : 1) * (dw === 0 && h >= 18 ? 1.3 : 1);
        const conversions = pois(r, clicks * cvr);
        out.by_hour.push({ platform, dow: DOW[dw], hour: h, cost: r2(cost), clicks, conversions, revenue: r2(conversions * 54) });
      }
    }
  }
  return out;
}
