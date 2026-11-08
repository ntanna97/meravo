import assert from "node:assert/strict";
import {
  authorizeUrl, missingScopes, needsRefresh, parseAdsId, parseSelection, providerConfig, providersForFeed, PROVIDER_IDS, PROVIDERS,
  reconcileSelection, tokenSet, type Account,
} from "../../lib/connect/providers.ts";
import {
  enumLabel, frequencyBucket, ga4Funnel, ga4StoreDaily, googleCampaigns, googleChannel, googleDevices, googleHours, googleKeywords,
  googleSearchTerms, linkedinChannelDaily, linkedinWeekly, metaAds, metaChannel, metaChannelDaily, metaDevice, metaFrequency, metaHours,
  metaPurchases, micros, redditWeekly, weekStart, window,
} from "../../lib/connect/map.ts";
import { coverage, OTHER_SOURCES } from "../../lib/connect/sources.ts";
import { pickStates } from "../../lib/skills/pick.ts";
import { FEEDS, normalize } from "../../lib/skills/feeds.ts";
import { SKILLS } from "../../lib/skills/registry.ts";

// ---- Config: switched off unless the flag AND every key AND an https origin are set ---------------------
const env = { APP_ORIGIN: "https://meravo.vercel.app", GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", GOOGLE_ADS_DEVELOPER_TOKEN: "dev", GOOGLE_CONNECTIONS_ENABLED: "true" };
assert.equal(providerConfig("google", { ...env, GOOGLE_CONNECTIONS_ENABLED: "false" }), null);
assert.equal(providerConfig("google", { ...env, GOOGLE_ADS_DEVELOPER_TOKEN: "" }), null);
assert.equal(providerConfig("google", { ...env, APP_ORIGIN: "http://meravo.vercel.app" }), null);
assert.equal(providerConfig("meta", env), null, "Meta needs its own keys and flag");
const g = providerConfig("google", { ...env, GOOGLE_ADS_LOGIN_CUSTOMER_ID: "123-456-7890" })!;
assert.equal(g.redirectUri, "https://meravo.vercel.app/api/connect/google/callback");
assert.equal(g.loginCustomerId, "1234567890");
assert.equal(g.developerToken, "dev");

// ---- Approval pages ask for read-only access, offline for Google, permanent for Reddit -------------------
const gu = new URL(authorizeUrl(g, "s".repeat(43)));
assert.equal(gu.origin + gu.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
assert.equal(gu.searchParams.get("access_type"), "offline");
assert.equal(gu.searchParams.get("prompt"), "consent");
assert.ok(gu.searchParams.get("scope")!.includes("auth/adwords") && gu.searchParams.get("scope")!.includes("analytics.readonly"));
const m = providerConfig("meta", { APP_ORIGIN: "https://meravo.vercel.app", META_APP_ID: "a", META_APP_SECRET: "b", META_CONNECTIONS_ENABLED: "true" })!;
const mu = new URL(authorizeUrl(m, "s".repeat(43)));
assert.match(mu.pathname, /^\/v\d+\.\d+\/dialog\/oauth$/);
assert.equal(mu.searchParams.get("scope"), "ads_read");
const r = providerConfig("reddit", { APP_ORIGIN: "https://meravo.vercel.app", REDDIT_CLIENT_ID: "a", REDDIT_CLIENT_SECRET: "b", REDDIT_CONNECTIONS_ENABLED: "true" })!;
assert.equal(new URL(authorizeUrl(r, "s".repeat(43))).searchParams.get("duration"), "permanent");
for (const id of PROVIDER_IDS) assert.ok(PROVIDERS[id].scopes.every((s) => !/manage|write|ads_management|rw_/i.test(s)), `${id} asks only for read access`);

// ---- Tokens: refresh token kept across refreshes; refresh two minutes early -----------------------------
const t0 = tokenSet({ access_token: "a1", refresh_token: "r1", expires_in: 3600, scope: "x y" }, null, 1_000);
assert.equal(t0.expires_at, 1_000 + 3_600_000);
const t1 = tokenSet({ access_token: "a2", expires_in: 3600 }, t0, 2_000);
assert.equal(t1.refresh_token, "r1");
assert.equal(t1.scope, "x y");
assert.equal(needsRefresh(t1, t1.expires_at! - 60_000), true);
assert.equal(needsRefresh(t1, t1.expires_at! - 600_000), false);
assert.equal(needsRefresh({ ...t1, expires_at: null }), false);
assert.throws(() => tokenSet({}));
assert.deepEqual(missingScopes("linkedin", "r_ads"), ["r_ads_reporting"]);
assert.deepEqual(missingScopes("linkedin", ""), [], "no scope list returned = can't tell, don't block");

// ---- Account choice: one per kind, only known accounts, auto-pick a kind's only option --------------------
const accts: Account[] = [
  { id: "ads:1111111111", name: "Brand US", kind: "ads" }, { id: "ads:2222222222:9999999999", name: "Brand CA (via Agency)", kind: "ads" },
  { id: "ga4:12345", name: "Store", kind: "ga4" },
];
assert.deepEqual(reconcileSelection(accts, []), ["ga4:12345"], "two Ads accounts: owner must choose; one property: picked");
assert.deepEqual(reconcileSelection(accts, ["ads:1111111111", "ads:2222222222:9999999999"]), ["ads:1111111111", "ga4:12345"]);
assert.deepEqual(reconcileSelection(accts, ["ads:3333333333"]), ["ga4:12345"], "a vanished account is dropped");
assert.deepEqual(parseSelection(accts, ["ads:2222222222:9999999999", "", "ga4:12345"]), ["ads:2222222222:9999999999", "ga4:12345"]);
assert.equal(parseSelection(accts, ["ads:4444444444"]), null);
assert.equal(parseSelection(accts, ["ads:1111111111", "ads:2222222222:9999999999"]), null);
assert.deepEqual(parseAdsId("ads:2222222222:9999999999"), { customer: "2222222222", login: "9999999999" });
assert.deepEqual(parseAdsId("ads:1111111111"), { customer: "1111111111", login: null });
assert.equal(parseAdsId("ads:1; DROP"), null);

// ---- Mapping helpers --------------------------------------------------------------------------------------
assert.equal(enumLabel("TARGET_CPA"), "Target CPA");
assert.equal(enumLabel("PERFORMANCE_MAX"), "Performance Max");
assert.equal(enumLabel("BELOW_AVERAGE"), "Below average");
assert.equal(enumLabel("MAXIMIZE_CONVERSIONS"), "Maximize conversions");
assert.equal(enumLabel("UNSPECIFIED"), "");
assert.equal(micros("12345678"), 12.35);
assert.equal(weekStart("2026-11-08"), "2026-11-02", "Sunday belongs to the week starting Monday");
assert.equal(weekStart("2026-11-02"), "2026-11-02");
assert.deepEqual(window(90, new Date("2026-11-08T03:00:00Z")), { from: "2026-08-10", to: "2026-11-07" });
assert.equal(googleChannel("SEARCH"), "Google Search");
assert.equal(googleChannel("PERFORMANCE_MAX"), "Google PMax", "matches the sample's channel names");
assert.equal(metaChannel("RT | 30d visitors"), "Meta Retargeting");
assert.equal(metaChannel("Prospecting | Broad"), "Meta Prospecting");
assert.equal(metaDevice("iphone"), "Mobile");
assert.equal(metaDevice("ipad"), "Tablet");
assert.equal(metaDevice("desktop"), "Desktop");
assert.deepEqual(["1", "5", "6", "10", "11", "21+"].map(frequencyBucket), ["1", "5", "6-10", "6-10", "11+", "11+"]);
assert.equal(metaPurchases([{ action_type: "link_click", value: "40" }, { action_type: "purchase", value: "3" }, { action_type: "omni_purchase", value: "4" }]), 4, "omni first, never summed");

// ---- Google Ads results → feed rows (shape of googleAds:searchStream JSON) -------------------------------
const gc = googleCampaigns([{
  segments: { date: "2026-11-01" }, campaign: { name: "NB | Serum", advertisingChannelType: "SEARCH", biddingStrategyType: "TARGET_CPA", targetCpa: { targetCpaMicros: "45000000" } },
  campaignBudget: { amountMicros: "50000000" }, metrics: { impressions: "1000", clicks: "50", costMicros: "75500000", conversions: 2.5, conversionsValue: 130.2, searchImpressionShare: 0.42, searchBudgetLostImpressionShare: 0.3 },
}]);
assert.deepEqual(gc[0], { date: "2026-11-01", campaign: "NB | Serum", campaign_type: "Search", bid_strategy: "Target CPA", budget: 50, target_cpa: 45, impressions: 1000, clicks: 50, cost: 75.5, conversions: 2.5, revenue: 130.2, is_share: 0.42, lost_budget: 0.3, lost_rank: 0 });
const st = googleSearchTerms([
  { searchTermView: { searchTerm: "vitamin c serum", status: "NONE" }, segments: { searchTermMatchType: "PHRASE", keyword: { info: { text: "vitamin c" } } }, campaign: { name: "C" }, adGroup: { name: "A" }, metrics: { clicks: "3", costMicros: "3000000" } },
  { searchTermView: { searchTerm: "vitamin c serum", status: "NONE" }, segments: { searchTermMatchType: "PHRASE", keyword: { info: { text: "vitamin c" } } }, campaign: { name: "C" }, adGroup: { name: "A" }, metrics: { clicks: "2", costMicros: "1000000" } },
]);
assert.equal(st.length, 1, "same term rolled up");
assert.equal(st[0].cost, 4);
assert.equal(st[0].status, "None");
assert.equal(st[0].match_type, "Phrase");
const kw = googleKeywords([{ adGroupCriterion: { keyword: { text: "serum", matchType: "EXACT" }, qualityInfo: { qualityScore: 4, searchPredictedCtr: "BELOW_AVERAGE", creativeQualityScore: "AVERAGE", postClickQualityScore: "ABOVE_AVERAGE" } }, campaign: { name: "C" }, adGroup: { name: "A" }, metrics: { clicks: "10", costMicros: "25000000" } }]);
assert.deepEqual([kw[0].qs, kw[0].exp_ctr, kw[0].ad_relevance, kw[0].lp_exp, kw[0].cpc], [4, "Below average", "Average", "Above average", 2.5]);
assert.equal(googleDevices([{ campaign: { name: "C" }, segments: { device: "MOBILE" }, metrics: { costMicros: "1000000" } }])[0].device, "Mobile");
assert.deepEqual(googleHours([{ segments: { dayOfWeek: "MONDAY", hour: 14 }, metrics: { costMicros: "2000000" } }])[0], { platform: "Google Ads", dow: "Monday", hour: 14, cost: 2, clicks: 0, conversions: 0, revenue: 0 });

// ---- GA4 → funnel and store sales -----------------------------------------------------------------------
const rep = (dims: string[], mets: string[], rows: string[][]) => ({ dimensionHeaders: dims.map((name) => ({ name })), metricHeaders: mets.map((name) => ({ name })), rows: rows.map((r) => ({ dimensionValues: r.slice(0, dims.length).map((value) => ({ value })), metricValues: r.slice(dims.length).map((value) => ({ value })) })) });
const fun = ga4Funnel(
  rep(["sessionSource", "deviceCategory"], ["sessions"], [["google", "mobile", "1000"], ["tiny", "desktop", "10"], ["tiny2", "desktop", "20"]]),
  rep(["sessionSource", "deviceCategory", "eventName"], ["eventCount"], [["google", "mobile", "view_item", "600"], ["google", "mobile", "purchase", "20"], ["google", "mobile", "scroll", "999"]]),
);
assert.deepEqual(fun[0], { source: "google", device: "Mobile", sessions: 1000, product_views: 600, add_to_cart: 0, checkout: 0, purchases: 20 });
assert.equal(fun.find((f) => f.source === "(other)")?.sessions, 30, "small sources grouped");
const sd = ga4StoreDaily(rep(["date", "newVsReturning"], ["purchaseRevenue", "transactions"], [["20261101", "new", "100", "2"], ["20261101", "returning", "50.5", "1"]]));
assert.deepEqual(sd, [{ date: "2026-11-01", revenue: 150.5, orders: 3, new_customer_revenue: 100 }]);

// ---- Meta insights → feed rows ----------------------------------------------------------------------------
const ma = metaAds([{ date_start: "2026-11-01", campaign_name: "Prospecting", adset_name: "Broad", ad_name: "UGC 1", objective: "OUTCOME_SALES", spend: "40.5", impressions: "5000", reach: "4000", frequency: "1.25", inline_link_clicks: "60", actions: [{ action_type: "purchase", value: "2" }], action_values: [{ action_type: "purchase", value: "110" }] }]);
assert.deepEqual(ma[0], { date: "2026-11-01", campaign: "Prospecting", ad_set: "Broad", ad: "UGC 1", objective: "Sales", cost: 40.5, impressions: 5000, reach: 4000, frequency: 1.25, clicks: 60, conversions: 2, revenue: 110 });
const mf = metaFrequency([{ campaign_name: "C", frequency_value: "7", spend: "10", reach: "100" }, { campaign_name: "C", frequency_value: "8", spend: "5", reach: "50" }]);
assert.deepEqual([mf.length, mf[0].bucket, mf[0].cost, mf[0].reach], [1, "6-10", 15, 150]);
const mh = metaHours([{ date_start: "2026-11-02", hourly_stats_aggregated_by_audience_time_zone: "14:00:00 - 14:59:59", spend: "3" }]);
assert.deepEqual([mh[0].dow, mh[0].hour, mh[0].cost], ["Monday", 14, 3]);
const mcd = metaChannelDaily([{ date_start: "2026-11-01", campaign_name: "Retargeting 7d", spend: "10" }, { date_start: "2026-11-01", campaign_name: "Broad", spend: "20" }, { date_start: "2026-11-01", campaign_name: "Interest", spend: "5" }]);
assert.deepEqual(mcd.map((x) => [x.channel, x.spend]).sort(), [["Meta Prospecting", 25], ["Meta Retargeting", 10]]);

// ---- LinkedIn and Reddit → weekly rows -------------------------------------------------------------------
const li = [
  { dateRange: { start: { year: 2026, month: 11, day: 2 } }, pivotValues: ["urn:li:sponsoredCampaign:77"], costInLocalCurrency: "100.5", impressions: 1000, clicks: 10, oneClickLeads: 2, oneClickLeadFormOpens: 6 },
  { dateRange: { start: { year: 2026, month: 11, day: 4 } }, pivotValues: ["urn:li:sponsoredCampaign:77"], costInLocalCurrency: "50", impressions: 500, clicks: 5, oneClickLeads: 1, oneClickLeadFormOpens: 2, externalWebsiteConversions: 1 },
];
const lw = linkedinWeekly(li, { "77": { name: "Founders", objective: "LEAD_GENERATION", format: "SINGLE_IMAGE" } });
assert.deepEqual([lw.length, lw[0].week, lw[0].campaign, lw[0].objective, lw[0].spend, lw[0].leads, lw[0].form_opens], [1, "2026-11-02", "Founders", "Lead generation", 150.5, 3, 8]);
assert.equal(linkedinChannelDaily(li).find((x) => x.date === "2026-11-04")?.conversions, 2);
const rw = redditWeekly([{ date: "2026-11-03", campaign_id: "c1", ad_group_id: "g1", community: "SkincareAddiction", spend: 25_000_000, impressions: 900, clicks: 9, conversion_purchase_clicks: 1 }], { campaigns: { c1: "Launch" }, adGroups: { g1: "Skincare subs" } });
assert.deepEqual([rw[0].week, rw[0].campaign, rw[0].community, rw[0].spend, rw[0].conversions], ["2026-11-02", "Launch", "r/SkincareAddiction", 25, 1]);

// ---- Synced rows read exactly like an upload (normalize by key) ------------------------------------------
const feedOf = (id: string) => FEEDS.find((f) => f.id === id)!;
const asStored = (id: string, rows: Record<string, unknown>[]) => normalize({ ...feedOf(id), columns: feedOf(id).columns.map((c) => ({ ...c, label: c.key, aliases: [] })) }, rows);
assert.deepEqual(asStored("google_campaigns", gc)[0], gc[0]);
assert.deepEqual(asStored("meta_ads", ma)[0], ma[0]);
for (const [id, rows] of [["google_campaigns", gc], ["google_search_terms", st], ["google_keywords", kw], ["funnel", fun], ["store_daily", sd], ["meta_ads", ma], ["meta_frequency", mf], ["linkedin_campaigns", lw], ["reddit_campaigns", rw]] as const) {
  const keys = feedOf(id).columns.map((c) => c.key).sort();
  assert.deepEqual(Object.keys(rows[0]).sort(), keys, `${id}: mapper fills exactly the feed's columns`);
}

// ---- Which data a feed uses: upload vs sample vs synced platforms combined -------------------------------
const row = (id: string, feed: string, source: "upload" | "sample" | "sync", provider: string | null, at: string, n = 5) => ({ id, feed, source, provider, file_name: source === "upload" ? "f.csv" : null, row_count: n, created_at: at });
const states = pickStates([
  row("1", "by_device", "upload", null, "2026-11-01T00:00:00Z"),
  row("2", "by_device", "sync", "google", "2026-11-02T00:00:00Z", 10),
  row("3", "by_device", "sync", "meta", "2026-11-03T00:00:00Z", 7),
  row("4", "by_device", "sync", "google", "2026-11-04T00:00:00Z", 11),
  row("5", "meta_ads", "sync", "meta", "2026-11-02T00:00:00Z"),
  row("6", "meta_ads", "upload", null, "2026-11-05T00:00:00Z"),
  row("7", "funnel", "sync", "google", "2026-11-01T00:00:00Z"),
  row("8", "funnel", "sample", null, "2026-11-03T00:00:00Z"),
]);
assert.deepEqual([states.get("by_device")!.source, states.get("by_device")!.ids, states.get("by_device")!.providers, states.get("by_device")!.rows], ["sync", ["4", "3"], ["google", "meta"], 18], "newest sync per platform, combined");
assert.equal(states.get("meta_ads")!.source, "upload", "a newer upload wins over the sync");
assert.equal(states.get("funnel")!.source, "sample", "switching back to the sample wins");
const after = pickStates([row("1", "x_feed", "sync", "meta", "2026-11-01T00:00:00Z"), row("2", "x_feed", "upload", null, "2026-11-02T00:00:00Z"), row("3", "x_feed", "sync", "google", "2026-11-03T00:00:00Z")]);
assert.deepEqual(after.get("x_feed")!.ids, ["3"], "a sync older than the last upload isn't combined");

// ---- Every feed has exactly one home on the Connections page; every platform feed is a real feed ---------
const cov = coverage();
assert.deepEqual(cov.missing, [], `feeds with no source: ${cov.missing.join(", ")}`);
assert.equal(cov.other.length, new Set(cov.other).size, "no feed listed twice under other sources");
for (const f of [...cov.connected, ...cov.other]) assert.ok(FEEDS.some((x) => x.id === f), `${f} is a real feed`);
for (const id of PROVIDER_IDS) for (const f of PROVIDERS[id].uploadOnly) assert.ok(OTHER_SOURCES.some((s) => s.feeds.includes(f)), `${f} has an upload home`);
assert.deepEqual(providersForFeed("by_device"), ["google", "meta"]);
assert.deepEqual(providersForFeed("channel_daily"), ["google", "meta", "linkedin", "reddit"]);
// Every running skill can get all of its data either by connecting or by upload.
for (const s of SKILLS) for (const f of s.feeds) assert.ok(cov.connected.includes(f) || cov.other.includes(f), `${s.slug} needs ${f}`);

console.log("connect ok");
