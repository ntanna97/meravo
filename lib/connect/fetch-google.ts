// Kitchen: Google Ads (REST googleAds:searchStream with GAQL) + Google Analytics 4 (Data API) report pulls.
// Read-only: Meravo never changes bids, budgets or campaigns.
import type { Row } from "../skills/types.ts";
import { accessToken, AccessLost, api, cfgFor } from "./api";
import {
  ga4Funnel, ga4StoreDaily, GA4_FUNNEL_EVENTS, googleAdCopy, googleAssets, googleCampaigns, googleChannelDaily, googleDevices,
  googleGeo, googleHours, googleKeywords, googleSearchTerms, window,
} from "./map.ts";
import { parseAdsId, type Account } from "./providers.ts";
import type { PullResult } from "./pull.ts";

type Obj = Record<string, unknown>;

async function gaql(orgId: string, customer: string, login: string | null, query: string): Promise<Obj[]> {
  const c = cfgFor("google");
  const token = await accessToken(orgId, "google");
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, "developer-token": c.developerToken!, "Content-Type": "application/json" };
  const via = login ?? c.loginCustomerId;
  if (via) headers["login-customer-id"] = via;
  const batches = await api<{ results?: Obj[] }[]>(`https://googleads.googleapis.com/${c.versions.googleAds}/customers/${customer}/googleAds:searchStream`,
    { method: "POST", headers, body: JSON.stringify({ query }), label: "Google Ads" });
  return (batches ?? []).flatMap((b) => b.results ?? []);
}

/** Ads accounts (incl. those under a manager) and Analytics properties this login can reach. */
export async function googleAccounts(orgId: string): Promise<{ accounts: Account[]; notes: string[] }> {
  const c = cfgFor("google");
  const token = await accessToken(orgId, "google");
  const accounts: Account[] = [];
  const notes: string[] = [];
  try {
    const list = await api<{ resourceNames?: string[] }>(`https://googleads.googleapis.com/${c.versions.googleAds}/customers:listAccessibleCustomers`,
      { headers: { Authorization: `Bearer ${token}`, "developer-token": c.developerToken! }, label: "Google Ads" });
    for (const rn of (list.resourceNames ?? []).slice(0, 25)) {
      const id = rn.replace("customers/", "");
      try {
        const [me] = await gaql(orgId, id, id, "SELECT customer.id, customer.descriptive_name, customer.manager FROM customer LIMIT 1");
        const name = String((me?.customer as Obj)?.descriptiveName ?? id);
        if ((me?.customer as Obj)?.manager) {
          const kids = await gaql(orgId, id, id, "SELECT customer_client.id, customer_client.descriptive_name FROM customer_client WHERE customer_client.manager = false AND customer_client.status = 'ENABLED' AND customer_client.level <= 2");
          for (const k of kids.slice(0, 100)) {
            const cc = k.customerClient as Obj;
            accounts.push({ id: `ads:${cc.id}:${id}`, name: `${cc.descriptiveName ?? cc.id} (via ${name})`, kind: "ads" });
          }
        } else accounts.push({ id: `ads:${id}`, name, kind: "ads" });
      } catch (e) {
        if (e instanceof AccessLost) throw e;
        // Cancelled / suspended accounts can't be queried: skip them.
      }
    }
  } catch (e) {
    if (e instanceof AccessLost) throw e;
    notes.push(`Google Ads accounts couldn't be listed: ${(e as Error).message.slice(0, 160)}`);
  }
  try {
    const sum = await api<{ accountSummaries?: { displayName?: string; propertySummaries?: { property: string; displayName?: string }[] }[] }>(
      "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200", { headers: { Authorization: `Bearer ${token}` }, label: "Google Analytics" });
    for (const a of sum.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) {
      accounts.push({ id: `ga4:${p.property.replace("properties/", "")}`, name: `${p.displayName ?? p.property}${a.displayName ? ` (${a.displayName})` : ""}`, kind: "ga4" });
    }
  } catch (e) {
    if (e instanceof AccessLost) throw e;
    notes.push(`Google Analytics properties couldn't be listed: ${(e as Error).message.slice(0, 160)}`);
  }
  // Unique ids (an account can appear under two managers), names trimmed.
  const seen = new Set<string>();
  return { accounts: accounts.filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true))).slice(0, 200).map((a) => ({ ...a, name: a.name.slice(0, 120) })), notes };
}

const M = "metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value";

/** Pulls every Google feed for the chosen Ads account and Analytics property. One failing report doesn't stop the rest. */
export async function pullGoogle(orgId: string, selected: string[], today = new Date()): Promise<PullResult> {
  const feeds: Record<string, Row[]> = {};
  const notes: string[] = [];
  const step = async (feed: string, fn: () => Promise<Row[]>) => {
    try { feeds[feed] = await fn(); } catch (e) {
      if (e instanceof AccessLost) throw e;
      notes.push(`${feed}: ${(e as Error).message.slice(0, 200)}`);
    }
  };
  const ads = selected.map(parseAdsId).find(Boolean);
  if (ads) {
    const q = (query: string) => gaql(orgId, ads.customer, ads.login, query);
    const w90 = window(90, today), wYear = window(425, today);
    const d90 = `segments.date BETWEEN '${w90.from}' AND '${w90.to}'`;
    await step("google_campaigns", async () => googleCampaigns(await q(`SELECT segments.date, campaign.name, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign_budget.amount_micros, campaign.target_cpa.target_cpa_micros, ${M}, metrics.search_impression_share, metrics.search_budget_lost_impression_share, metrics.search_rank_lost_impression_share FROM campaign WHERE ${d90} AND campaign.status != 'REMOVED'`)));
    await step("channel_daily", async () => googleChannelDaily(await q(`SELECT segments.date, campaign.advertising_channel_type, ${M} FROM campaign WHERE segments.date BETWEEN '${wYear.from}' AND '${wYear.to}'`)));
    await step("google_search_terms", async () => googleSearchTerms(await q(`SELECT search_term_view.search_term, search_term_view.status, segments.search_term_match_type, campaign.name, ad_group.name, segments.keyword.info.text, ${M} FROM search_term_view WHERE ${d90} AND metrics.impressions > 0`)));
    await step("google_keywords", async () => googleKeywords(await q(`SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, campaign.name, ad_group.name, ad_group_criterion.quality_info.quality_score, ad_group_criterion.quality_info.search_predicted_ctr, ad_group_criterion.quality_info.creative_quality_score, ad_group_criterion.quality_info.post_click_quality_score, ${M} FROM keyword_view WHERE ${d90} AND ad_group_criterion.status != 'REMOVED'`)));
    await step("google_assets", async () => googleAssets(await q(`SELECT campaign.name, campaign_asset.field_type, campaign_asset.status, asset.resource_name, asset.name, asset.sitelink_asset.link_text, asset.callout_asset.callout_text, asset.structured_snippet_asset.header, asset.structured_snippet_asset.values, asset.call_asset.phone_number, asset.promotion_asset.promotion_target, asset.text_asset.text, metrics.impressions, metrics.clicks FROM campaign_asset WHERE ${d90} AND campaign_asset.status != 'REMOVED'`)));
    await step("by_device", async () => googleDevices(await q(`SELECT campaign.name, segments.device, ${M} FROM campaign WHERE ${d90}`)));
    await step("by_geo", async () => {
      const rows = await q(`SELECT segments.geo_target_region, ${M} FROM geographic_view WHERE ${d90}`);
      const keys = [...new Set(rows.map((r) => String((r.segments as Obj)?.geoTargetRegion ?? "")).filter(Boolean))];
      const names: Record<string, string> = {};
      for (let i = 0; i < keys.length; i += 100) {
        const list = keys.slice(i, i + 100).map((k) => `'${k.replace(/[^A-Za-z0-9/]/g, "")}'`).join(", ");
        for (const g of await q(`SELECT geo_target_constant.resource_name, geo_target_constant.name FROM geo_target_constant WHERE geo_target_constant.resource_name IN (${list})`)) {
          const gt = g.geoTargetConstant as Obj;
          names[String(gt.resourceName)] = String(gt.name);
        }
      }
      return googleGeo(rows, names);
    });
    await step("by_hour", async () => googleHours(await q(`SELECT segments.day_of_week, segments.hour, ${M} FROM campaign WHERE ${d90}`)));
    await step("ad_copy", async () => googleAdCopy(await q(`SELECT ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ${M} FROM ad_group_ad WHERE ${d90} AND ad_group_ad.ad.type = 'RESPONSIVE_SEARCH_AD' AND metrics.impressions > 0`)));
  } else notes.push("No Google Ads account chosen yet.");

  const ga4 = selected.find((x) => x.startsWith("ga4:"))?.slice(4);
  if (ga4 && /^\d+$/.test(ga4)) {
    const token = await accessToken(orgId, "google");
    const report = (body: Obj) => api<Obj>(`https://analyticsdata.googleapis.com/v1beta/properties/${ga4}:runReport`,
      { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ limit: 100000, ...body }), label: "Google Analytics" });
    const w90 = window(90, today), wYear = window(425, today);
    await step("funnel", async () => {
      const range = [{ startDate: w90.from, endDate: w90.to }];
      const sessions = await report({ dateRanges: range, dimensions: [{ name: "sessionSource" }, { name: "deviceCategory" }], metrics: [{ name: "sessions" }] });
      const events = await report({ dateRanges: range, dimensions: [{ name: "sessionSource" }, { name: "deviceCategory" }, { name: "eventName" }], metrics: [{ name: "eventCount" }],
        dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: GA4_FUNNEL_EVENTS } } } });
      return ga4Funnel(sessions, events);
    });
    await step("store_daily", async () => ga4StoreDaily(await report({ dateRanges: [{ startDate: wYear.from, endDate: wYear.to }], dimensions: [{ name: "date" }, { name: "newVsReturning" }], metrics: [{ name: "purchaseRevenue" }, { name: "transactions" }] })));
  }
  return { feeds, notes };
}
