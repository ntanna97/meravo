// The 49 skills Neil added, as Meravo features. Each has the feeds it needs and (once built) a runner.
import type { Row, SkillResult } from "./types.ts";
import { googleAudit, keywordCannibalization, qualityScore, searchTermMining, wastedSpend } from "./run/google.ts";
import { audienceOverlap, creativeFatigue, frequencyCaps, metaAudit } from "./run/meta.ts";
import { anomalyDetection, dayHour, deviceSplit, geoAnalysis, pacingMonitor } from "./run/ops.ts";
import { budgetScenarios, channelMix, roasForecast, spendAllocator } from "./run/measure.ts";
import { abAnalyzer, abSetup, attributionComparison, conversionPaths, retargetingWindow } from "./run/journey.ts";
import { extensionAudit, linkedinAudit, redditAudit } from "./run/channels.ts";
import { competitorCreative, competitorTeardown, copyVariants, landingCro, landingVsAd } from "./run/creative.ts";
import { namingConvention, utmBuilder } from "./run/tracking.ts";
import { aiVisibility, brandMonitoring, citationGaps } from "./run/visibility.ts";
import { aeoOptimizer, pseoBuilder, pseoPlaybook, seoAssistant } from "./run/seo.ts";
import { emailSequence, icpResearch, repurposer } from "./run/content.ts";
import { accountStructure, benchmarks, bidStrategy, cpaDiagnostics, reportNarrative, weeklySummary } from "./run/account.ts";

export type Data = Record<string, Row[]>;
export type Group = "Audit & fix" | "Watch & alert" | "Budget & measurement" | "Testing" | "Creative & copy" | "Search, SEO & AI visibility" | "Reporting";
export type Skill = {
  slug: string;
  name: string;
  group: Group;
  platforms: string;
  /** What the client gets, in one line. */
  blurb: string;
  feeds: string[];
  batch: 1 | 2 | 3 | 4;
  run?: (d: Data) => SkillResult;
};

export const SKILLS: Skill[] = [
  // ---- Batch 1 (live) ----
  { slug: "wasted-spend-finder", name: "Wasted spend finder", group: "Audit & fix", platforms: "Google · Meta", batch: 1, feeds: ["google_campaigns", "google_search_terms", "meta_ads"], run: wastedSpend, blurb: "Search terms, ads and word patterns spending without converting, with exclusion lists ready to upload." },
  { slug: "search-term-mining", name: "Search term mining", group: "Search, SEO & AI visibility", platforms: "Google", batch: 1, feeds: ["google_campaigns", "google_search_terms", "google_keywords"], run: searchTermMining, blurb: "Converting searches you don't bid on yet, grouped by theme, with match types and starting bids." },
  { slug: "keyword-cannibalization-check", name: "Keyword cannibalization", group: "Audit & fix", platforms: "Google", batch: 1, feeds: ["google_search_terms", "google_keywords"], run: keywordCannibalization, blurb: "Where your own campaigns bid against each other, who should win, and the negatives to fix it." },
  { slug: "quality-score-breakdown", name: "Quality Score breakdown", group: "Audit & fix", platforms: "Google", batch: 1, feeds: ["google_keywords"], run: qualityScore, blurb: "Which part of Quality Score drags each keyword down, ranked by what fixing it saves per click." },
  { slug: "google-ads-audit", name: "Google Ads audit", group: "Audit & fix", platforms: "Google", batch: 1, feeds: ["google_campaigns", "google_search_terms", "google_keywords"], run: googleAudit, blurb: "Account health score across waste, Quality Score, bidding, budgets and keyword structure." },
  { slug: "meta-ads-audit", name: "Meta Ads audit", group: "Audit & fix", platforms: "Meta", batch: 1, feeds: ["meta_ads", "meta_overlap"], run: metaAudit, blurb: "Ad set health: learning limits, fatigue, overlap, retargeting share, scaling room and tracking checks." },
  { slug: "creative-fatigue-detection", name: "Creative fatigue", group: "Watch & alert", platforms: "Meta", batch: 1, feeds: ["meta_ads"], run: creativeFatigue, blurb: "Which ads to rotate now vs next week, from click-rate decay, rising CPM and frequency." },
  { slug: "frequency-cap-recommendations", name: "Frequency caps", group: "Budget & measurement", platforms: "Meta", batch: 1, feeds: ["meta_frequency"], run: frequencyCaps, blurb: "The number of views per person after which extra impressions stop selling, per campaign." },
  { slug: "audience-overlap-analysis", name: "Audience overlap", group: "Audit & fix", platforms: "Meta", batch: 1, feeds: ["meta_overlap", "meta_ads"], run: audienceOverlap, blurb: "Ad sets competing in the same auctions, and whether to merge or exclude." },
  { slug: "pacing-monitor", name: "Pacing monitor", group: "Watch & alert", platforms: "Google · Meta", batch: 1, feeds: ["budgets", "google_campaigns", "meta_ads"], run: pacingMonitor, blurb: "Where each campaign lands this month at current pace, and the daily budget to hit target." },
  { slug: "anomaly-detection", name: "Anomaly detection", group: "Watch & alert", platforms: "Google · Meta", batch: 1, feeds: ["google_campaigns", "meta_ads"], run: anomalyDetection, blurb: "CPC spikes, conversion drops and spend surges in the last 7 days, with what usually causes them." },
  { slug: "device-performance-split", name: "Device performance", group: "Budget & measurement", platforms: "Google · Meta", batch: 1, feeds: ["by_device"], run: deviceSplit, blurb: "Where mobile, desktop and tablet diverge, with bid adjustments ready to apply." },
  { slug: "day-hour-performance-breakdown", name: "Day and hour", group: "Budget & measurement", platforms: "Google · Meta", batch: 1, feeds: ["by_hour"], run: dayHour, blurb: "When ads sell and when they burn money, with the savings and what you'd give up." },
  { slug: "geo-performance-analysis", name: "Geo performance", group: "Budget & measurement", platforms: "Google · Meta", batch: 1, feeds: ["by_geo"], run: geoAnalysis, blurb: "Regions quietly eating budget and ones that deserve more, with location bid adjustments." },
  // ---- Batch 2: measurement ----
  { slug: "channel-mix-optimizer", name: "Channel mix optimizer", group: "Budget & measurement", platforms: "All channels", batch: 2, feeds: ["channel_daily"], run: channelMix, blurb: "The best split of your total budget across channels, from marginal return." },
  { slug: "ad-spend-allocator", name: "Ad spend allocator", group: "Budget & measurement", platforms: "All channels", batch: 2, feeds: ["channel_daily", "store_daily"], run: spendAllocator, blurb: "Where to move money using MER, marginal ROAS and diminishing returns." },
  { slug: "budget-scenario-planner", name: "Budget scenarios", group: "Budget & measurement", platforms: "Google · Meta", batch: 2, feeds: ["channel_daily"], run: budgetScenarios, blurb: "What happens to CPA, ROAS and volume if you spend more or less." },
  { slug: "roas-forecasting", name: "ROAS forecast", group: "Budget & measurement", platforms: "Google · Meta", batch: 2, feeds: ["channel_daily"], run: roasForecast, blurb: "30/60/90-day ROAS with a likely range, not a single guess." },
  { slug: "attribution-model-comparison", name: "Attribution models compared", group: "Budget & measurement", platforms: "Google · Meta", batch: 2, feeds: ["conversion_paths", "channel_daily"], run: attributionComparison, blurb: "How credit shifts between campaigns under six attribution models." },
  { slug: "conversion-path-analysis", name: "Conversion paths", group: "Budget & measurement", platforms: "Google · Meta", batch: 2, feeds: ["conversion_paths", "funnel"], run: conversionPaths, blurb: "How people move from first ad to purchase, and where they drop off." },
  { slug: "retargeting-window-analysis", name: "Retargeting window", group: "Budget & measurement", platforms: "Meta", batch: 2, feeds: ["conversion_lag"], run: retargetingWindow, blurb: "The right retargeting window per audience, from when people actually buy." },
  { slug: "cpa-diagnostics", name: "CPA diagnostics", group: "Watch & alert", platforms: "Google · Meta", batch: 2, feeds: ["google_campaigns", "meta_ads"], run: cpaDiagnostics, blurb: "Why CPA spiked, split into CPM, click rate, conversion rate and mix." },
  { slug: "performance-benchmarking", name: "Benchmarks", group: "Reporting", platforms: "Google · Meta", batch: 2, feeds: ["google_campaigns", "meta_ads"], run: benchmarks, blurb: "Your metrics against your vertical, adjusted for account size." },
  { slug: "bid-strategy-recommendations", name: "Bid strategy", group: "Audit & fix", platforms: "Google", batch: 2, feeds: ["google_campaigns"], run: bidStrategy, blurb: "The right bid strategy for each campaign, from its volume and goals." },
  { slug: "account-structure-review", name: "Account structure", group: "Audit & fix", platforms: "Google · Meta", batch: 2, feeds: ["google_campaigns", "google_search_terms", "meta_ads"], run: accountStructure, blurb: "Over- and under-segmentation, and what to consolidate." },
  { slug: "ab-test-setup-and-analysis", name: "A/B test planner", group: "Testing", platforms: "Google · Meta", batch: 2, feeds: ["experiments"], run: abSetup, blurb: "Sample sizes before you start and a winner only when it's real." },
  { slug: "ab-test-analyzer", name: "A/B test analyzer", group: "Testing", platforms: "Google · Meta", batch: 2, feeds: ["experiments"], run: abAnalyzer, blurb: "Significance, segments and next test ideas from your results." },
  { slug: "weekly-account-summary", name: "Weekly summary", group: "Reporting", platforms: "Google · Meta", batch: 2, feeds: ["google_campaigns", "meta_ads", "budgets"], run: weeklySummary, blurb: "What improved, what declined and what needs attention this week." },
  { slug: "client-report-narratives", name: "Report narrative", group: "Reporting", platforms: "Google · Meta", batch: 2, feeds: ["google_campaigns", "meta_ads"], run: reportNarrative, blurb: "The executive summary paragraph for the top of a report." },
  // ---- Batch 3: other platforms + creative ----
  { slug: "linkedin-ads-audit", name: "LinkedIn Ads audit", group: "Audit & fix", platforms: "LinkedIn", batch: 3, feeds: ["linkedin_campaigns"], run: linkedinAudit, blurb: "CTR, audience quality, lead form friction and budget issues." },
  { slug: "reddit-ads-audit", name: "Reddit Ads audit", group: "Audit & fix", platforms: "Reddit", batch: 3, feeds: ["reddit_campaigns"], run: redditAudit, blurb: "Subreddit targeting, fatigue and bid problems." },
  { slug: "ad-extension-audit", name: "Ad extensions", group: "Audit & fix", platforms: "Google", batch: 3, feeds: ["google_assets", "google_campaigns"], run: (d: Data) => extensionAudit(d), blurb: "Missing, weak and outdated sitelinks, callouts and snippets, with replacements." },
  { slug: "landing-page-audit", name: "Landing page vs ad", group: "Creative & copy", platforms: "Google · Meta", batch: 3, feeds: ["landing_pages"], run: landingVsAd, blurb: "Message match between each ad and the page it sends people to." },
  { slug: "landing-page-audit-39", name: "Landing page CRO", group: "Creative & copy", platforms: "Google · Meta", batch: 3, feeds: ["landing_pages"], run: landingCro, blurb: "Headline, CTA, trust and mobile friction, ranked by impact." },
  { slug: "ad-copy-variant-generator", name: "Ad copy variants", group: "Creative & copy", platforms: "Google · Meta", batch: 3, feeds: ["ad_copy"], run: copyVariants, blurb: "What your winning ads have in common, and new variants that test it." },
  { slug: "competitor-creative-analysis", name: "Competitor creative", group: "Creative & copy", platforms: "Meta · Google", batch: 3, feeds: ["competitor_ads", "ad_copy"], run: (d: Data) => competitorCreative(d), blurb: "Competitors' angles, formats and CTAs, and the gaps you can take." },
  { slug: "competitor-teardown", name: "Competitor teardown", group: "Creative & copy", platforms: "Web", batch: 3, feeds: ["competitor_pages"], run: competitorTeardown, blurb: "Competitors' positioning, objection handling and CTA strategy." },
  { slug: "utm-tracking-generator", name: "UTM builder", group: "Reporting", platforms: "All channels", batch: 3, feeds: ["campaign_plan"], run: utmBuilder, blurb: "Consistent UTMs, GA4 event names and tracking specs." },
  { slug: "campaign-naming-convention-builder", name: "Naming conventions", group: "Reporting", platforms: "Google · Meta", batch: 3, feeds: ["google_campaigns", "meta_ads"], run: namingConvention, blurb: "One filterable naming scheme across platforms, with renames for every campaign." },
  // ---- Batch 4: SEO, AI visibility, content ----
  { slug: "ai-visibility-audit", name: "AI visibility audit", group: "Search, SEO & AI visibility", platforms: "AI answers", batch: 4, feeds: ["ai_answers", "brand_inputs"], run: aiVisibility, blurb: "Where you show up in ChatGPT, Claude, Gemini and Perplexity answers vs competitors." },
  { slug: "brand-answer-monitoring", name: "Brand answer monitoring", group: "Search, SEO & AI visibility", platforms: "AI answers", batch: 4, feeds: ["ai_answers", "brand_inputs"], run: brandMonitoring, blurb: "Wrong or outdated claims AI assistants make about you, week over week." },
  { slug: "citation-source-gap-finder", name: "Citation gaps", group: "Search, SEO & AI visibility", platforms: "AI answers", batch: 4, feeds: ["ai_answers", "brand_inputs"], run: citationGaps, blurb: "The pages AI cites in your category, and which ones you can get into." },
  { slug: "content-aeo-optimizer", name: "Answer-ready content", group: "Search, SEO & AI visibility", platforms: "AI answers", batch: 4, feeds: ["site_pages", "ai_answers"], run: aeoOptimizer, blurb: "Pages restructured so AI assistants can quote and cite them." },
  { slug: "e2e-seo-assistant", name: "SEO assistant", group: "Search, SEO & AI visibility", platforms: "Google", batch: 4, feeds: ["site_pages", "keyword_gaps", "ai_answers"], run: seoAssistant, blurb: "Technical issues, content gaps and on-page fixes in one plan." },
  { slug: "programmatic-seo-builder", name: "Programmatic SEO builder", group: "Search, SEO & AI visibility", platforms: "Google", batch: 4, feeds: ["brand_inputs"], run: pseoBuilder, blurb: "Page templates, title patterns, linking and schema for pages at scale." },
  { slug: "programmatic-seo-playbook", name: "Programmatic SEO playbook", group: "Search, SEO & AI visibility", platforms: "Google", batch: 4, feeds: ["brand_inputs"], run: pseoPlaybook, blurb: "Which of the 7 proven programmatic SEO plays fits you." },
  { slug: "content-repurposer", name: "Content repurposer", group: "Creative & copy", platforms: "All channels", batch: 4, feeds: ["brand_inputs"], run: repurposer, blurb: "One long piece turned into posts, threads, email snippets, hooks and scripts." },
  { slug: "email-sequence-writer", name: "Email sequences", group: "Creative & copy", platforms: "Email", batch: 4, feeds: ["brand_inputs"], run: emailSequence, blurb: "Nurture sequences with subject lines, preview text and body copy." },
  { slug: "icp-research-assistant", name: "ICP research", group: "Creative & copy", platforms: "All channels", batch: 4, feeds: ["brand_inputs"], run: icpResearch, blurb: "Buyer personas with pains, objections, triggers and messaging angles." },
];

export const skillBySlug = (s: string) => SKILLS.find((x) => x.slug === s);
export const GROUPS: Group[] = ["Audit & fix", "Watch & alert", "Budget & measurement", "Testing", "Creative & copy", "Search, SEO & AI visibility", "Reporting"];
