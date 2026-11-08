// Every place the Skills get data from, for the Connections page. Ad platforms sign in (providers.ts);
// these are the sources that come in by upload or from what the brand types into Meravo.
import { FEEDS } from "../skills/feeds.ts";
import { PROVIDERS, PROVIDER_IDS } from "./providers.ts";

export type OtherSource = { key: string; title: string; how: string; feeds: string[] };

export const OTHER_SOURCES: OtherSource[] = [
  { key: "plans", title: "Your plans and budgets", how: "Upload your media plan, monthly budgets and A/B test results as spreadsheets. No platform keeps these for you.", feeds: ["budgets", "campaign_plan", "experiments"] },
  { key: "website", title: "Your website and search", how: "Upload a Search Console + crawl export, a keyword-gap export (Ahrefs or Semrush), and a sheet of your landing pages. Direct Search Console and page-crawl connections come later.", feeds: ["site_pages", "keyword_gaps", "landing_pages"] },
  { key: "competitors", title: "Competitors", how: "Upload what you see in the Meta Ad Library and Google Ads Transparency Center, and a row per competitor landing page.", feeds: ["competitor_ads", "competitor_pages"] },
  { key: "ai", title: "AI assistants", how: "Run the prompt panel from the AI visibility skill in ChatGPT, Claude, Gemini and Perplexity, and upload one row per answer. Automatic runs come later.", feeds: ["ai_answers"] },
  { key: "brand", title: "Brand inputs", how: "A two-column sheet (Field, Value): who you sell to, your offer, proof points, competitors and known facts. The writing skills draft only from this.", feeds: ["brand_inputs"] },
  { key: "gaps", title: "Reports the platforms don't share with apps", how: "Meta's audience overlap tool and Google Analytics' conversion paths and time lag aren't available to connected apps. Export them from the platform and upload.", feeds: ["meta_overlap", "conversion_paths", "conversion_lag"] },
];

/** Every feed is covered exactly once by "a platform fills it" or "an other source" (checked by a unit test). */
export function coverage(): { connected: string[]; other: string[]; missing: string[] } {
  const connected = [...new Set(PROVIDER_IDS.flatMap((id) => PROVIDERS[id].feeds))];
  const other = OTHER_SOURCES.flatMap((s) => s.feeds);
  const missing = FEEDS.map((f) => f.id).filter((f) => !connected.includes(f) && !other.includes(f));
  return { connected, other, missing };
}
