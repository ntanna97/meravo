// Data feeds: each one is a report a brand already exports (or that a connector will pull later).
// Columns use the platforms' own export names, so the synthetic sample, a CSV upload and a future API
// connector all pass through the same reader.

import type { Row } from "./types.ts";

export type ColType = "text" | "num" | "date";
export type Column = { key: string; label: string; type: ColType; aliases?: string[]; optional?: boolean; /** Long text (kept up to 20,000 characters instead of 300). */ long?: boolean };
export type Feed = {
  id: string;
  name: string;
  platform: "Google Ads" | "Meta Ads" | "LinkedIn Ads" | "Reddit Ads" | "TikTok Ads" | "Cross-channel" | "GA4" | "Website" | "Competitors" | "AI answers" | "Brand inputs";
  /** Where a client finds this report today. */
  howToExport: string;
  /** What the future connector will be. */
  connector: string;
  columns: Column[];
};

const n = (key: string, label: string, aliases: string[] = [], optional = false): Column => ({ key, label, type: "num", aliases, optional });
const t = (key: string, label: string, aliases: string[] = [], optional = false): Column => ({ key, label, type: "text", aliases, optional });
const d = (key: string, label: string, aliases: string[] = []): Column => ({ key, label, type: "date", aliases });

export const FEEDS: Feed[] = [
  {
    id: "google_campaigns",
    name: "Google Ads campaigns by day",
    platform: "Google Ads",
    howToExport: "Google Ads → Campaigns → Segment by Day → Download (CSV).",
    connector: "Google Ads API (needs a developer token)",
    columns: [
      d("date", "Day", ["Date"]),
      t("campaign", "Campaign"),
      t("campaign_type", "Campaign type", ["Advertising channel"]),
      t("bid_strategy", "Bid strategy type", ["Bid strategy"]),
      n("budget", "Budget", ["Daily budget"]),
      n("target_cpa", "Target CPA", [], true),
      n("impressions", "Impr.", ["Impressions"]),
      n("clicks", "Clicks"),
      n("cost", "Cost", ["Spend"]),
      n("conversions", "Conversions", ["Conv."]),
      n("revenue", "Conv. value", ["Conversion value"]),
      n("is_share", "Search impr. share", [], true),
      n("lost_budget", "Search lost IS (budget)", [], true),
      n("lost_rank", "Search lost IS (rank)", [], true),
    ],
  },
  {
    id: "google_search_terms",
    name: "Google Ads search terms",
    platform: "Google Ads",
    howToExport: "Google Ads → Insights and reports → Search terms → last 90 days → Download.",
    connector: "Google Ads API",
    columns: [
      t("term", "Search term"),
      t("match_type", "Match type"),
      t("campaign", "Campaign"),
      t("ad_group", "Ad group"),
      t("keyword", "Keyword"),
      n("impressions", "Impr.", ["Impressions"]),
      n("clicks", "Clicks"),
      n("cost", "Cost"),
      n("conversions", "Conversions", ["Conv."]),
      n("revenue", "Conv. value", ["Conversion value"]),
      t("status", "Added/Excluded", ["Status"], true),
    ],
  },
  {
    id: "google_keywords",
    name: "Google Ads keywords with Quality Score",
    platform: "Google Ads",
    howToExport: "Google Ads → Keywords → add the Quality Score columns → Download.",
    connector: "Google Ads API",
    columns: [
      t("keyword", "Keyword"),
      t("match_type", "Match type"),
      t("campaign", "Campaign"),
      t("ad_group", "Ad group"),
      n("qs", "Quality Score"),
      t("exp_ctr", "Exp. CTR", ["Expected CTR"]),
      t("ad_relevance", "Ad relevance"),
      t("lp_exp", "Landing page exp.", ["Landing page experience"]),
      n("cpc", "Avg. CPC"),
      n("impressions", "Impr.", ["Impressions"]),
      n("clicks", "Clicks"),
      n("cost", "Cost"),
      n("conversions", "Conversions", ["Conv."]),
      n("revenue", "Conv. value", ["Conversion value"]),
    ],
  },
  {
    id: "meta_ads",
    name: "Meta ads by day",
    platform: "Meta Ads",
    howToExport: "Ads Manager → Ads tab → Breakdown: Time → Day → Reports → Export table data (CSV).",
    connector: "Meta Marketing API (needs app review)",
    columns: [
      d("date", "Day", ["Reporting starts", "Date"]),
      t("campaign", "Campaign name"),
      t("ad_set", "Ad set name"),
      t("ad", "Ad name"),
      t("objective", "Objective", [], true),
      n("cost", "Amount spent (USD)", ["Amount spent", "Spend"]),
      n("impressions", "Impressions"),
      n("reach", "Reach"),
      n("frequency", "Frequency"),
      n("clicks", "Link clicks", ["Clicks (all)"]),
      n("conversions", "Purchases", ["Results"]),
      n("revenue", "Purchases conversion value", ["Purchase conversion value"]),
    ],
  },
  {
    id: "meta_overlap",
    name: "Meta audience overlap",
    platform: "Meta Ads",
    howToExport: "Ads Manager → Audiences → tick two or more → Actions → Show audience overlap. One row per pair.",
    connector: "Meta Marketing API",
    columns: [
      t("a", "Ad set A"),
      t("b", "Ad set B"),
      n("size_a", "Audience size A"),
      n("size_b", "Audience size B"),
      n("overlap_pct", "Overlap %"),
    ],
  },
  {
    id: "meta_frequency",
    name: "Meta results by frequency",
    platform: "Meta Ads",
    howToExport: "Ads Manager → Campaigns → Breakdown: Delivery → Frequency → Export.",
    connector: "Meta Marketing API",
    columns: [
      t("campaign", "Campaign name"),
      t("objective", "Objective"),
      t("bucket", "Frequency"),
      n("reach", "Reach"),
      n("impressions", "Impressions"),
      n("cost", "Amount spent (USD)", ["Amount spent"]),
      n("conversions", "Purchases", ["Results"]),
    ],
  },
  {
    id: "budgets",
    name: "Monthly budgets",
    platform: "Cross-channel",
    howToExport: "Your media plan: one row per campaign with its budget for the month.",
    connector: "Typed in Meravo, or your media plan sheet",
    columns: [t("month", "Month"), t("platform", "Platform"), t("campaign", "Campaign"), n("budget", "Monthly budget")],
  },
  {
    id: "by_device",
    name: "Results by device",
    platform: "Cross-channel",
    howToExport: "Google: Campaigns → Segment → Device. Meta: Breakdown → Delivery → Impression device. Last 90 days.",
    connector: "Google Ads + Meta APIs",
    columns: [
      t("platform", "Platform"),
      t("campaign", "Campaign"),
      t("device", "Device"),
      n("cost", "Cost", ["Amount spent (USD)"]),
      n("impressions", "Impr.", ["Impressions"]),
      n("clicks", "Clicks"),
      n("conversions", "Conversions", ["Purchases"]),
      n("revenue", "Conv. value", ["Purchases conversion value"]),
    ],
  },
  {
    id: "by_geo",
    name: "Results by location",
    platform: "Cross-channel",
    howToExport: "Google: Locations report (Region). Meta: Breakdown → Delivery → Region. Last 90 days.",
    connector: "Google Ads + Meta APIs",
    columns: [
      t("platform", "Platform"),
      t("region", "Region", ["State", "Location"]),
      n("cost", "Cost", ["Amount spent (USD)"]),
      n("impressions", "Impr.", ["Impressions"]),
      n("clicks", "Clicks"),
      n("conversions", "Conversions", ["Purchases"]),
      n("revenue", "Conv. value", ["Purchases conversion value"]),
    ],
  },
  {
    id: "by_hour",
    name: "Results by day of week and hour",
    platform: "Cross-channel",
    howToExport: "Google: Reports → Day and hour. Meta: Breakdown → Time → Time of day (viewer's time zone). Last 90 days.",
    connector: "Google Ads + Meta APIs",
    columns: [
      t("platform", "Platform"),
      t("dow", "Day of week"),
      n("hour", "Hour of day", ["Hour"]),
      n("cost", "Cost", ["Amount spent (USD)"]),
      n("clicks", "Clicks"),
      n("conversions", "Conversions", ["Purchases"]),
      n("revenue", "Conv. value", ["Purchases conversion value"]),
    ],
  },
  {
    id: "channel_daily",
    name: "Spend and results by channel, by day",
    platform: "Cross-channel",
    howToExport: "One row per channel per day: from each ad platform's daily report, or your reporting sheet. 90 days minimum; a full year lets forecasts use last year's seasons.",
    connector: "Google Ads, Meta, TikTok APIs",
    columns: [d("date", "Date", ["Day"]), t("channel", "Channel"), n("spend", "Spend", ["Cost", "Amount spent (USD)"]), n("impressions", "Impressions", ["Impr."], true), n("clicks", "Clicks", [], true), n("conversions", "Conversions", ["Purchases"]), n("revenue", "Revenue", ["Conv. value", "Purchases conversion value"])],
  },
  {
    id: "store_daily",
    name: "Store sales by day",
    platform: "Website",
    howToExport: "Shopify → Analytics → Reports → Sales over time → by day → Export. Add new-customer sales if you have them.",
    connector: "Shopify (already connectable on Connections)",
    columns: [d("date", "Date", ["Day"]), n("revenue", "Total sales", ["Revenue", "Net sales"]), n("orders", "Orders"), n("new_customer_revenue", "New customer sales", ["New customer revenue"], true)],
  },
  {
    id: "conversion_paths",
    name: "Conversion paths",
    platform: "GA4",
    howToExport: "GA4 → Advertising → Attribution → Conversion paths → Export. One row per path, channels separated by \">\".",
    connector: "GA4 Data API",
    columns: [t("path", "Path", ["Conversion path"]), n("conversions", "Conversions"), n("revenue", "Revenue", ["Purchase revenue"]), n("days", "Days to conversion", ["Avg days to conversion"]), t("segment", "Customer type", ["Segment"], true)],
  },
  {
    id: "funnel",
    name: "Funnel by source and device",
    platform: "GA4",
    howToExport: "GA4 → Explore → Funnel exploration (session start → view item → add to cart → begin checkout → purchase), broken down by source and device.",
    connector: "GA4 Data API",
    columns: [t("source", "Source"), t("device", "Device"), n("sessions", "Sessions"), n("product_views", "Product views", ["View item"]), n("add_to_cart", "Add to cart"), n("checkout", "Begin checkout", ["Checkout"]), n("purchases", "Purchases", ["Purchase"])],
  },
  {
    id: "conversion_lag",
    name: "Days from first visit to purchase",
    platform: "GA4",
    howToExport: "GA4 → Advertising → Attribution → time lag, by first-visit source. One row per source × days bucket. Add retargeting spend per bucket if you have it.",
    connector: "GA4 Data API + Meta",
    columns: [t("source", "First-visit source", ["Source"]), t("bucket", "Days to purchase", ["Days"]), n("conversions", "Conversions"), n("spend", "Retargeting spend", [], true), n("current_window", "Current window (days)", [], true)],
  },
  {
    id: "experiments",
    name: "A/B test results",
    platform: "Cross-channel",
    howToExport: "Your test tool or Ads Manager's A/B test report. One row per test × variant × segment (use \"All\" for the total).",
    connector: "Meta / Google experiments, or your testing tool",
    columns: [t("test", "Test"), t("variant", "Variant"), t("segment", "Segment"), n("users", "Users", ["Visitors", "Sessions"]), n("conversions", "Conversions"), n("revenue", "Revenue", [], true), d("start", "Start date"), d("end", "End date"), t("hypothesis", "Hypothesis", [], true), t("metric", "Primary metric", [], true)],
  },
  {
    id: "linkedin_campaigns",
    name: "LinkedIn campaigns by week",
    platform: "LinkedIn Ads",
    howToExport: "Campaign Manager → Campaigns → time breakdown: weekly → Export (CSV). Add the form field count and qualified leads from your CRM if you have them.",
    connector: "LinkedIn Marketing API",
    columns: [d("week", "Week", ["Start Date (in UTC)", "Date"]), t("campaign", "Campaign Name", ["Campaign"]), t("objective", "Campaign Objective", ["Objective"]), t("format", "Ad Format", ["Format"], true), t("audience", "Audience", ["Targeting"], true), n("audience_size", "Audience size", [], true), n("spend", "Total Spent", ["Spend"]), n("impressions", "Impressions"), n("clicks", "Clicks"), n("form_opens", "Lead Form Opens", [], true), n("leads", "Leads"), n("form_fields", "Form fields", [], true), n("qualified", "Qualified leads", [], true)],
  },
  {
    id: "reddit_campaigns",
    name: "Reddit ad groups by week",
    platform: "Reddit Ads",
    howToExport: "Reddit Ads Manager → Reports → Ad group level, weekly, with community and placement breakdowns → Download.",
    connector: "Reddit Ads API",
    columns: [d("week", "Week", ["Date"]), t("campaign", "Campaign"), t("ad_group", "Ad group"), t("community", "Community", ["Subreddit"]), n("community_size", "Community size", ["Members"], true), t("placement", "Placement", [], true), t("headline", "Ad headline", ["Headline"], true), t("bid_type", "Bid type", [], true), n("spend", "Spend", ["Amount spent"]), n("impressions", "Impressions"), n("clicks", "Clicks"), n("conversions", "Conversions", ["Purchases"])],
  },
  {
    id: "google_assets",
    name: "Google Ads assets (extensions)",
    platform: "Google Ads",
    howToExport: "Google Ads → Assets → table view → add Campaign, Status, Last modified → Download.",
    connector: "Google Ads API",
    columns: [t("campaign", "Campaign"), t("type", "Asset type"), t("text", "Asset", ["Asset text"]), t("status", "Status"), n("impressions", "Impr.", ["Impressions"]), n("clicks", "Clicks"), d("updated", "Last modified", ["Last updated"])],
  },
  {
    id: "landing_pages",
    name: "Landing pages and the ads that send traffic",
    platform: "Website",
    howToExport: "One row per landing page: the ad headline and offer driving to it, what the page shows above the fold, and GA4 sessions and conversion rate by device.",
    connector: "GA4 + page crawl (coming)",
    columns: [t("url", "URL"), t("campaign", "Campaign", [], true), t("ad_headline", "Ad headline"), t("ad_offer", "Ad offer", [], true), t("page_headline", "Page headline", ["H1"]), t("subheadline", "Subheadline", [], true), t("cta", "Primary CTA", ["CTA"]), t("cta_above_fold", "CTA above fold"), t("offer_on_page", "Offer on page", [], true), n("trust_signals", "Trust signals", [], true), n("form_fields", "Form fields", [], true), n("mobile_load", "Mobile load (s)", ["Load time"], true), n("nav_links", "Navigation links", [], true), n("sessions", "Sessions"), n("mobile_share", "Mobile share", [], true), n("mobile_cvr", "Mobile CVR"), n("desktop_cvr", "Desktop CVR")],
  },
  {
    id: "ad_copy",
    name: "Ad copy with results",
    platform: "Cross-channel",
    howToExport: "Meta: Ads tab with Headline, Body and CTA columns. Google: Ads & assets → Assets (headlines/descriptions) with performance. One row per ad.",
    connector: "Google Ads + Meta APIs",
    columns: [t("platform", "Platform"), t("ad", "Ad name", ["Ad"]), t("headline", "Headline"), t("body", "Body", ["Primary text", "Description"], true), t("cta", "CTA", ["Call to action"], true), n("impressions", "Impressions", ["Impr."]), n("clicks", "Clicks"), n("conversions", "Conversions", ["Purchases"]), n("spend", "Spend", ["Cost", "Amount spent (USD)"], true)],
  },
  {
    id: "competitor_ads",
    name: "Competitor ads",
    platform: "Competitors",
    howToExport: "Meta Ad Library / Google Ads Transparency Center: one row per competitor ad with text, format, CTA and the dates it was first and last seen.",
    connector: "Meta Ad Library API (coming)",
    columns: [t("competitor", "Competitor"), t("platform", "Platform"), t("text", "Ad text"), t("format", "Format"), t("cta", "CTA"), d("first_seen", "First seen"), d("last_seen", "Last seen"), t("active", "Active", [], true)],
  },
  {
    id: "competitor_pages",
    name: "Competitor landing pages",
    platform: "Competitors",
    howToExport: "One row per competitor page (and one for yours, named \"You\"): headline, subheadline, main button, proof shown, objections answered, price, guarantee.",
    connector: "Page crawl (coming)",
    columns: [t("competitor", "Competitor"), t("url", "URL"), t("headline", "Headline"), t("subheadline", "Subheadline", [], true), t("cta", "Primary CTA", ["CTA"]), t("proof", "Proof shown", [], true), t("objections", "Objections answered", [], true), t("price_shown", "Price shown", [], true), t("guarantee", "Guarantee", [], true), t("audience", "Audience named", [], true)],
  },
  {
    id: "campaign_plan",
    name: "Campaign plan",
    platform: "Cross-channel",
    howToExport: "Your launch plan: one row per campaign × channel, with audience, product, geo, offer, creative and the landing URL.",
    connector: "Typed in Meravo, or your plan sheet",
    columns: [t("campaign", "Campaign"), t("channel", "Channel"), t("objective", "Objective"), t("audience", "Audience"), t("product", "Product", [], true), t("geo", "Geo", [], true), t("offer", "Offer", [], true), t("creative", "Creative", [], true), d("launch", "Launch date"), t("url", "Landing URL", ["URL"])],
  },
  {
    id: "ai_answers",
    name: "AI assistant answers (prompt panel)",
    platform: "AI answers",
    howToExport: "Run the prompt panel (Meravo lists it in AI visibility audit) in each assistant and record one row per prompt × assistant × run: the brands named in order, the links cited, and what it said about you.",
    connector: "Automated panel runs (coming)",
    columns: [d("run_date", "Run date", ["Date"]), t("assistant", "Assistant"), t("prompt", "Prompt"), t("prompt_type", "Prompt type", [], true), t("brands", "Brands mentioned", ["Brands"]), t("cited", "Cited URLs", ["Citations"], true), { key: "claim", label: "What it said about you", type: "text", aliases: ["Claim"], optional: true, long: true }, t("sentiment", "Sentiment", [], true)],
  },
  {
    id: "site_pages",
    name: "Site pages with search data",
    platform: "Website",
    howToExport: "Search Console → Pages (last 28 days) joined with a crawl (Screaming Frog or similar): title, meta, H1, word count, schema, internal links, Core Web Vitals.",
    connector: "Search Console API + crawl (coming)",
    columns: [t("url", "URL", ["Address"]), t("title", "Title", ["Title 1"]), t("meta", "Meta description", ["Meta Description 1"], true), t("h1", "H1", ["H1-1"]), n("words", "Word count"), t("keyword", "Target keyword", ["Top query"]), n("volume", "Keyword volume", ["Volume"], true), n("position", "Position", ["Average position"]), n("clicks", "Clicks"), n("impressions", "Impressions"), t("indexable", "Indexable", ["Indexability"]), t("schema", "Has schema", [], true), n("internal_links", "Internal links in", ["Inlinks"], true), n("lcp", "LCP (s)", [], true), n("cls", "CLS", [], true), t("faq", "Has FAQ", [], true), t("table", "Has comparison table", [], true), t("answer_first", "Answer in first 100 words", [], true), d("updated", "Last updated")],
  },
  {
    id: "keyword_gaps",
    name: "Keyword gaps vs competitors",
    platform: "Website",
    howToExport: "Ahrefs / Semrush Content Gap: keywords competitors rank for and you don't (or rank far lower).",
    connector: "Ahrefs or Semrush API (coming)",
    columns: [t("keyword", "Keyword"), n("volume", "Volume"), t("competitor", "Competitor"), n("their_position", "Their position"), n("your_position", "Your position", [], true), t("intent", "Intent", [], true)],
  },
  {
    id: "brand_inputs",
    name: "Brand inputs",
    platform: "Brand inputs",
    howToExport: "Two columns, Field and Value: brand, category, target customer, offer, objections, proof points, competitors, pillar content, ingredients, concerns, products, languages, known facts (\"Fact: …\"), discontinued products.",
    connector: "Brand memory (already in Meravo)",
    columns: [t("field", "Field"), { key: "value", label: "Value", type: "text", long: true }],
  },
];

export const feedById = (id: string) => FEEDS.find((f) => f.id === id);

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Match a file's headers to a feed's columns. Returns the map and any required columns that are missing. */
export function mapHeaders(feed: Feed, headers: string[]) {
  const byClean = new Map(headers.map((h) => [clean(h), h]));
  const map: Record<string, string> = {};
  const missing: string[] = [];
  for (const c of feed.columns) {
    const hit = [c.label, ...(c.aliases ?? [])].map(clean).find((x) => byClean.has(x));
    if (hit) map[c.key] = byClean.get(hit)!;
    else if (!c.optional) missing.push(c.label);
  }
  return { map, missing };
}

/** "$1,234.50" → 1234.5; "12.3%" → 12.3; "--" / "< 10%" → 0 / 10. */
export function toNum(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (v === null || v === undefined) return 0;
  const s = String(v).replace(/[$,\s]|USD/g, "").replace(/^[<>]/, "");
  if (s === "" || s === "--" || s === "-") return 0;
  const x = Number(s.replace(/%$/, ""));
  return Number.isFinite(x) ? x : 0;
}

/** Turn raw rows (keyed by export headers) into rows keyed by our column keys. */
export function normalize(feed: Feed, raw: Record<string, unknown>[]): Row[] {
  if (raw.length === 0) return [];
  const { map } = mapHeaders(feed, Object.keys(raw[0]));
  return raw.map((r) => {
    const out: Row = {};
    for (const c of feed.columns) {
      const src = map[c.key];
      const v = src === undefined ? undefined : r[src];
      out[c.key] = c.type === "num" ? toNum(v) : String(v ?? "").trim();
    }
    return out;
  });
}

/** Rows keyed by our keys → rows keyed by the export's own column names (for sample CSV downloads). */
export function toExport(feed: Feed, rows: Row[]): Record<string, string | number>[] {
  return rows.map((r) => Object.fromEntries(feed.columns.map((c) => [c.label, r[c.key] ?? ""])));
}

/** Which ad report a CSV is, from its header row: every required column must be there; the feed whose columns
 *  match most completely wins (ties: the feed with more matched columns). Null when nothing fits. */
export function detectFeed(headers: string[]): Feed | null {
  let best: { feed: Feed; score: number; hits: number } | null = null;
  for (const feed of FEEDS) {
    const { map, missing } = mapHeaders(feed, headers);
    if (missing.length) continue;
    const hits = Object.keys(map).length;
    const score = hits / feed.columns.length;
    if (!best || score > best.score || (score === best.score && hits > best.hits)) best = { feed, score, hits };
  }
  return best?.feed ?? null;
}

/** Rows keyed by the feed's column keys, read straight from the export's own headers. */
export function feedRows(feed: Feed, headers: string[], records: Record<string, string>[]): Record<string, string | number>[] {
  const { map } = mapHeaders(feed, headers);
  return records.map((r) => {
    const o: Record<string, string | number> = {};
    for (const c of feed.columns) {
      const v = map[c.key] === undefined ? "" : r[map[c.key]];
      o[c.key] = c.type === "num" ? toNum(v) : String(v ?? "").trim();
    }
    return o;
  });
}
