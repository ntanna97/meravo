// Turns each platform's API answers into Skills feed rows (pure, unit-tested with recorded-shape fixtures).
// Rows come out keyed by our feed column keys, the same shape a CSV upload is stored in, so the Skills
// can't tell a synced report from an uploaded one.

import type { Row } from "../skills/types.ts";

type Obj = Record<string, unknown>;

/** Reads "a.b.c" from nested API objects. */
export const at = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Obj)[k] : undefined), o);
export const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};
const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v)).trim();
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
export const micros = (v: unknown) => r2(n(v) / 1_000_000);

const UPPER = new Set(["CPA", "CPC", "CPM", "CPV", "ROAS", "TV", "URL", "CTR"]);
/** "TARGET_CPA" → "Target CPA", "PERFORMANCE_MAX" → "Performance Max", "ABOVE_AVERAGE" → "Above average". */
export function enumLabel(v: unknown): string {
  const raw = s(v);
  if (!raw || raw === "UNSPECIFIED" || raw === "UNKNOWN") return "";
  if (raw === "PERFORMANCE_MAX") return "Performance Max";
  if (raw === "DEMAND_GEN") return "Demand Gen";
  const words = raw.split("_").map((w) => (UPPER.has(w) ? w : w.toLowerCase()));
  return words.map((w, i) => (i === 0 && !UPPER.has(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

export const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Monday of the date's week (UTC), as YYYY-MM-DD. */
export function weekStart(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}
export const dowOf = (date: string) => DOW[new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay()];
/** "20261101" → "2026-11-01". */
export const ymd = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : v.slice(0, 10));

/** Adds rows that share a key (numbers summed, text kept from the first). */
export function rollUp(rows: Row[], keys: string[]): Row[] {
  const out = new Map<string, Row>();
  for (const r of rows) {
    const k = keys.map((x) => r[x]).join("\u0001");
    const have = out.get(k);
    if (!have) { out.set(k, { ...r }); continue; }
    for (const [f, v] of Object.entries(r)) if (typeof v === "number" && !keys.includes(f)) have[f] = r4(n(have[f]) + v);
  }
  return [...out.values()];
}

/** Keep the biggest rows when a report is longer than a feed may store (20,000 rows). */
export function capRows(rows: Row[], by: string, max = 20_000): Row[] {
  return rows.length <= max ? rows : [...rows].sort((a, b) => n(b[by]) - n(a[by])).slice(0, max);
}

// ---------------------------------------------------------------------------------------------------------
// Google Ads (GAQL results, camelCase JSON from googleAds:searchStream)
// ---------------------------------------------------------------------------------------------------------

export function googleChannel(type: unknown): string {
  const t = s(type);
  if (t === "SEARCH") return "Google Search";
  if (t === "PERFORMANCE_MAX") return "Google PMax";
  if (t === "VIDEO") return "YouTube";
  return `Google ${enumLabel(t) || "Other"}`;
}

const gm = (r: Obj) => ({
  impressions: n(at(r, "metrics.impressions")),
  clicks: n(at(r, "metrics.clicks")),
  cost: micros(at(r, "metrics.costMicros")),
  conversions: r2(n(at(r, "metrics.conversions"))),
  revenue: r2(n(at(r, "metrics.conversionsValue"))),
});

export const googleCampaigns = (results: Obj[]): Row[] => results.map((r) => ({
  date: s(at(r, "segments.date")),
  campaign: s(at(r, "campaign.name")),
  campaign_type: enumLabel(at(r, "campaign.advertisingChannelType")),
  bid_strategy: enumLabel(at(r, "campaign.biddingStrategyType")),
  budget: micros(at(r, "campaignBudget.amountMicros")),
  target_cpa: micros(at(r, "campaign.targetCpa.targetCpaMicros") ?? at(r, "campaign.maximizeConversions.targetCpaMicros")),
  ...gm(r),
  is_share: r4(n(at(r, "metrics.searchImpressionShare"))),
  lost_budget: r4(n(at(r, "metrics.searchBudgetLostImpressionShare"))),
  lost_rank: r4(n(at(r, "metrics.searchRankLostImpressionShare"))),
}));

export const googleSearchTerms = (results: Obj[]): Row[] => capRows(rollUp(results.map((r) => ({
  term: s(at(r, "searchTermView.searchTerm")),
  match_type: enumLabel(at(r, "segments.searchTermMatchType")),
  campaign: s(at(r, "campaign.name")),
  ad_group: s(at(r, "adGroup.name")),
  keyword: s(at(r, "segments.keyword.info.text")),
  ...gm(r),
  status: enumLabel(at(r, "searchTermView.status")) || "None",
})), ["term", "match_type", "campaign", "ad_group", "keyword"]), "cost");

export const googleKeywords = (results: Obj[]): Row[] => results.map((r) => {
  const m = gm(r);
  return {
    keyword: s(at(r, "adGroupCriterion.keyword.text")),
    match_type: enumLabel(at(r, "adGroupCriterion.keyword.matchType")),
    campaign: s(at(r, "campaign.name")),
    ad_group: s(at(r, "adGroup.name")),
    qs: n(at(r, "adGroupCriterion.qualityInfo.qualityScore")),
    exp_ctr: enumLabel(at(r, "adGroupCriterion.qualityInfo.searchPredictedCtr")),
    ad_relevance: enumLabel(at(r, "adGroupCriterion.qualityInfo.creativeQualityScore")),
    lp_exp: enumLabel(at(r, "adGroupCriterion.qualityInfo.postClickQualityScore")),
    cpc: m.clicks ? r2(m.cost / m.clicks) : 0,
    ...m,
  };
});

/** Asset text by type (sitelink, callout, structured snippet, call, price, image…). */
function assetText(r: Obj): string {
  const a = (at(r, "asset") ?? {}) as Obj;
  return s(at(a, "sitelinkAsset.linkText")) || s(at(a, "calloutAsset.calloutText"))
    || (Array.isArray(at(a, "structuredSnippetAsset.values")) ? `${s(at(a, "structuredSnippetAsset.header"))}: ${(at(a, "structuredSnippetAsset.values") as unknown[]).map(s).join(", ")}` : "")
    || s(at(a, "callAsset.phoneNumber")) || s(at(a, "promotionAsset.promotionTarget")) || s(at(a, "textAsset.text")) || s(at(a, "name")) || s(at(a, "imageAsset.fullSize.url")) || "(image)";
}
export const googleAssets = (results: Obj[], lastChanged: Record<string, string> = {}): Row[] => rollUp(results.map((r) => ({
  campaign: s(at(r, "campaign.name")),
  type: enumLabel(at(r, "campaignAsset.fieldType")),
  text: assetText(r),
  status: enumLabel(at(r, "campaignAsset.status")),
  impressions: n(at(r, "metrics.impressions")),
  clicks: n(at(r, "metrics.clicks")),
  updated: lastChanged[s(at(r, "asset.resourceName"))] ?? "",
})), ["campaign", "type", "text"]);

const GOOGLE_DEVICE: Record<string, string> = { MOBILE: "Mobile", DESKTOP: "Desktop", TABLET: "Tablet", CONNECTED_TV: "TV", OTHER: "Other" };
export const googleDevices = (results: Obj[]): Row[] => rollUp(results.map((r) => {
  const m = gm(r);
  return { platform: "Google Ads", campaign: s(at(r, "campaign.name")), device: GOOGLE_DEVICE[s(at(r, "segments.device"))] ?? "Other", cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["platform", "campaign", "device"]);

/** Region results; `names` maps geoTargetConstants/123 → "California". */
export const googleGeo = (results: Obj[], names: Record<string, string>): Row[] => rollUp(results.map((r) => {
  const m = gm(r);
  const key = s(at(r, "segments.geoTargetRegion"));
  return { platform: "Google Ads", region: names[key] ?? (key ? "Unknown region" : "Unknown"), cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["platform", "region"]);

export const googleHours = (results: Obj[]): Row[] => rollUp(results.map((r) => {
  const m = gm(r);
  return { platform: "Google Ads", dow: enumLabel(at(r, "segments.dayOfWeek")), hour: n(at(r, "segments.hour")), cost: m.cost, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["platform", "dow", "hour"]);

export const googleChannelDaily = (results: Obj[]): Row[] => rollUp(results.map((r) => {
  const m = gm(r);
  return { date: s(at(r, "segments.date")), channel: googleChannel(at(r, "campaign.advertisingChannelType")), spend: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["date", "channel"]);

/** Responsive search ads: first headline + first description, with results. */
export const googleAdCopy = (results: Obj[]): Row[] => results.map((r) => {
  const m = gm(r);
  const heads = (at(r, "adGroupAd.ad.responsiveSearchAd.headlines") as Obj[] | undefined) ?? [];
  const descs = (at(r, "adGroupAd.ad.responsiveSearchAd.descriptions") as Obj[] | undefined) ?? [];
  return {
    platform: "Google Ads",
    ad: s(at(r, "adGroupAd.ad.name")) || `${s(at(r, "adGroup.name"))} · ad ${s(at(r, "adGroupAd.ad.id"))}`,
    headline: heads.map((h) => s(h.text)).filter(Boolean).slice(0, 3).join(" | "),
    body: s(descs[0]?.text),
    cta: "",
    impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, spend: m.cost,
  };
}).filter((r) => r.headline);

// ---------------------------------------------------------------------------------------------------------
// Google Analytics 4 (Data API runReport)
// ---------------------------------------------------------------------------------------------------------

type Ga4Report = { dimensionHeaders?: { name: string }[]; metricHeaders?: { name: string }[]; rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[] };
/** runReport answer → plain records keyed by dimension / metric name. */
export function ga4Records(rep: Ga4Report): Record<string, string>[] {
  const dims = (rep.dimensionHeaders ?? []).map((h) => h.name), mets = (rep.metricHeaders ?? []).map((h) => h.name);
  return (rep.rows ?? []).map((r) => Object.fromEntries([
    ...dims.map((d, i) => [d, r.dimensionValues?.[i]?.value ?? ""]),
    ...mets.map((m, i) => [m, r.metricValues?.[i]?.value ?? "0"]),
  ]));
}

const GA_DEVICE: Record<string, string> = { mobile: "Mobile", desktop: "Desktop", tablet: "Tablet", smart_tv: "TV" };
const FUNNEL_EVENTS: Record<string, string> = { view_item: "product_views", add_to_cart: "add_to_cart", begin_checkout: "checkout", purchase: "purchases" };
export const GA4_FUNNEL_EVENTS = Object.keys(FUNNEL_EVENTS);
/** Sessions by source × device, plus funnel event counts by source × device. */
export function ga4Funnel(sessions: Ga4Report, events: Ga4Report): Row[] {
  const key = (r: Record<string, string>) => `${r.sessionSource || "(direct)"}\u0001${GA_DEVICE[r.deviceCategory] ?? "Other"}`;
  const out = new Map<string, Row>();
  const row = (r: Record<string, string>) => {
    const k = key(r);
    if (!out.has(k)) out.set(k, { source: r.sessionSource || "(direct)", device: GA_DEVICE[r.deviceCategory] ?? "Other", sessions: 0, product_views: 0, add_to_cart: 0, checkout: 0, purchases: 0 });
    return out.get(k)!;
  };
  for (const r of ga4Records(sessions)) { const o = row(r); o.sessions = n(o.sessions) + n(r.sessions); }
  for (const r of ga4Records(events)) { const f = FUNNEL_EVENTS[r.eventName]; if (f) { const o = row(r); o[f] = n(o[f]) + n(r.eventCount); } }
  // Small sources are noise in a funnel: keep sources with at least 50 sessions, the rest as "(other)".
  const rows = [...out.values()];
  const big = rows.filter((r) => n(r.sessions) >= 50);
  const rest = rows.filter((r) => n(r.sessions) < 50).map((r) => ({ ...r, source: "(other)" }));
  return rollUp([...big, ...rest], ["source", "device"]).sort((a, b) => n(b.sessions) - n(a.sessions));
}

/** Purchases revenue and orders by day, with new-customer revenue. */
export function ga4StoreDaily(rep: Ga4Report): Row[] {
  const out = new Map<string, Row>();
  for (const r of ga4Records(rep)) {
    const date = ymd(r.date);
    const o = out.get(date) ?? { date, revenue: 0, orders: 0, new_customer_revenue: 0 };
    o.revenue = r2(n(o.revenue) + n(r.purchaseRevenue));
    o.orders = n(o.orders) + n(r.transactions);
    if (r.newVsReturning === "new") o.new_customer_revenue = r2(n(o.new_customer_revenue) + n(r.purchaseRevenue));
    out.set(date, o);
  }
  return [...out.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

// ---------------------------------------------------------------------------------------------------------
// Meta Marketing API (Insights)
// ---------------------------------------------------------------------------------------------------------

type Action = { action_type?: string; value?: string | number };
const PURCHASE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase", "onsite_web_purchase"];
/** Purchases (or value) from Meta's actions list: first matching type, never summed (they overlap). */
export function metaPurchases(list: unknown): number {
  const a = Array.isArray(list) ? (list as Action[]) : [];
  for (const t of PURCHASE) { const hit = a.find((x) => x.action_type === t); if (hit) return r2(n(hit.value)); }
  return 0;
}
export const metaChannel = (campaign: string) => (/retarget|remarket|\brt\b|warm|dpa|catalog.*retarg/i.test(campaign) ? "Meta Retargeting" : "Meta Prospecting");
const mm = (r: Obj) => ({ cost: r2(n(r.spend)), impressions: n(r.impressions), clicks: n(r.inline_link_clicks), conversions: metaPurchases(r.actions), revenue: metaPurchases(r.action_values) });

export const metaAds = (rows: Obj[]): Row[] => rows.map((r) => {
  const m = mm(r);
  return {
    date: s(r.date_start), campaign: s(r.campaign_name), ad_set: s(r.adset_name), ad: s(r.ad_name), objective: enumLabel(s(r.objective).replace(/^OUTCOME_/, "")),
    cost: m.cost, impressions: m.impressions, reach: n(r.reach), frequency: r2(n(r.frequency)), clicks: m.clicks, conversions: m.conversions, revenue: m.revenue,
  };
});

/** Meta's frequency_value ("1".."20", "21+") → the skill's buckets 1–5, 6-10, 11+. */
export function frequencyBucket(v: unknown): string {
  const x = parseInt(s(v), 10);
  if (!Number.isFinite(x) || x < 1) return "1";
  return x <= 5 ? String(x) : x <= 10 ? "6-10" : "11+";
}
export const metaFrequency = (rows: Obj[]): Row[] => rollUp(rows.map((r) => {
  const m = mm(r);
  return { campaign: s(r.campaign_name), objective: enumLabel(s(r.objective).replace(/^OUTCOME_/, "")), bucket: frequencyBucket(r.frequency_value), reach: n(r.reach), impressions: m.impressions, cost: m.cost, conversions: m.conversions };
}), ["campaign", "bucket"]);

export function metaDevice(v: unknown): string {
  const d = s(v).toLowerCase();
  if (d === "desktop") return "Desktop";
  if (/ipad|tablet/.test(d)) return "Tablet";
  if (/iphone|ipod|android_smartphone|mobile|smartphone/.test(d)) return "Mobile";
  return "Other";
}
export const metaDevices = (rows: Obj[]): Row[] => rollUp(rows.map((r) => {
  const m = mm(r);
  return { platform: "Meta Ads", campaign: s(r.campaign_name), device: metaDevice(r.impression_device), cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["platform", "campaign", "device"]);

export const metaGeo = (rows: Obj[]): Row[] => rollUp(rows.map((r) => {
  const m = mm(r);
  return { platform: "Meta Ads", region: s(r.region) || "Unknown", cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["platform", "region"]);

/** Hourly breakdown ("14:00:00 - 14:59:59") by day → day of week × hour. */
export const metaHours = (rows: Obj[]): Row[] => rollUp(rows.map((r) => {
  const m = mm(r);
  const hour = parseInt(s(r.hourly_stats_aggregated_by_audience_time_zone).slice(0, 2), 10);
  return { platform: "Meta Ads", dow: dowOf(s(r.date_start)), hour: Number.isFinite(hour) ? hour : 0, cost: m.cost, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["platform", "dow", "hour"]);

export const metaChannelDaily = (rows: Obj[]): Row[] => rollUp(rows.map((r) => {
  const m = mm(r);
  return { date: s(r.date_start), channel: metaChannel(s(r.campaign_name)), spend: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, revenue: m.revenue };
}), ["date", "channel"]);

/** Ad-level totals joined with each ad's creative text. */
export function metaAdCopy(insights: Obj[], ads: Obj[]): Row[] {
  const byId = new Map(ads.map((a) => [s(a.id), a]));
  return rollUp(insights.map((r) => {
    const a = byId.get(s(r.ad_id)) ?? {};
    const m = mm(r);
    return {
      platform: "Meta Ads", ad: s(r.ad_name),
      headline: s(at(a, "creative.title")) || s(r.ad_name),
      body: s(at(a, "creative.body")),
      cta: enumLabel(at(a, "creative.call_to_action_type")),
      impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, spend: m.cost,
    };
  }), ["ad"]);
}

// ---------------------------------------------------------------------------------------------------------
// LinkedIn Marketing API (adAnalytics, pivot CAMPAIGN, daily)
// ---------------------------------------------------------------------------------------------------------

const liDate = (r: Obj) => {
  const d = at(r, "dateRange.start") as { year?: number; month?: number; day?: number } | undefined;
  return d?.year ? `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}` : "";
};
const liCampaignId = (r: Obj) => s((r.pivotValues as unknown[] | undefined)?.[0] ?? r.pivotValue).replace(/^urn:li:sponsoredCampaign:/, "");

export function linkedinWeekly(elements: Obj[], campaigns: Record<string, { name: string; objective: string; format: string }>): Row[] {
  return rollUp(elements.map((r) => {
    const c = campaigns[liCampaignId(r)];
    return {
      week: weekStart(liDate(r)), campaign: c?.name ?? `Campaign ${liCampaignId(r)}`, objective: enumLabel(c?.objective), format: enumLabel(c?.format), audience: "", audience_size: 0,
      spend: r2(n(r.costInLocalCurrency)), impressions: n(r.impressions), clicks: n(r.clicks),
      form_opens: n(r.oneClickLeadFormOpens), leads: n(r.oneClickLeads), form_fields: 0, qualified: 0,
    };
  }), ["week", "campaign"]).sort((a, b) => String(a.week).localeCompare(String(b.week)));
}
export const linkedinChannelDaily = (elements: Obj[]): Row[] => rollUp(elements.map((r) => ({
  date: liDate(r), channel: "LinkedIn Ads", spend: r2(n(r.costInLocalCurrency)), impressions: n(r.impressions), clicks: n(r.clicks),
  conversions: n(r.oneClickLeads) + n(r.externalWebsiteConversions), revenue: r2(n(r.conversionValueInLocalCurrency)),
})), ["date", "channel"]);

// ---------------------------------------------------------------------------------------------------------
// Reddit Ads API (v3 report rows). Field names follow Reddit's report fields; spend is in micro-currency.
// ---------------------------------------------------------------------------------------------------------

export function redditWeekly(rows: Obj[], names: { campaigns: Record<string, string>; adGroups: Record<string, string> }): Row[] {
  return rollUp(rows.map((r) => ({
    week: weekStart(s(r.date)), campaign: names.campaigns[s(r.campaign_id)] ?? s(r.campaign_id), ad_group: names.adGroups[s(r.ad_group_id)] ?? s(r.ad_group_id),
    community: s(r.community) ? `r/${s(r.community).replace(/^r\//, "")}` : "(not by community)", community_size: 0, placement: enumLabel(r.placement), headline: "", bid_type: "",
    spend: micros(r.spend), impressions: n(r.impressions), clicks: n(r.clicks), conversions: n(r.conversion_purchase_views) + n(r.conversion_purchase_clicks),
  })), ["week", "campaign", "ad_group", "community", "placement"]).sort((a, b) => String(a.week).localeCompare(String(b.week)));
}
export const redditChannelDaily = (rows: Obj[]): Row[] => rollUp(rows.map((r) => ({
  date: s(r.date).slice(0, 10), channel: "Reddit Ads", spend: micros(r.spend), impressions: n(r.impressions), clicks: n(r.clicks),
  conversions: n(r.conversion_purchase_views) + n(r.conversion_purchase_clicks), revenue: micros(r.conversion_purchase_total_value),
})), ["date", "channel"]);

/** The date window a sync asks for: the last `days` full days ending yesterday (UTC). */
export function window(days: number, today = new Date()): { from: string; to: string } {
  const to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from: iso(from), to: iso(to) };
}
