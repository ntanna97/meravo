// UTM builder and campaign naming convention.
import type { Data } from "../registry.ts";
import type { Finding, Row, SkillResult } from "../types.ts";
import { str } from "../util.ts";
import { empty } from "./measure.ts";

export const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s-]+/g, "_").replace(/_+/g, "_").slice(0, 40);
const SRC: Record<string, [string, string]> = {
  google: ["google", "cpc"], meta: ["meta", "paid_social"], facebook: ["meta", "paid_social"], instagram: ["meta", "paid_social"],
  tiktok: ["tiktok", "paid_social"], linkedin: ["linkedin", "paid_social"], reddit: ["reddit", "paid_social"], email: ["klaviyo", "email"], sms: ["attentive", "sms"],
};
const DYNAMIC: Record<string, string> = {
  google: "utm_source=google&utm_medium=cpc&utm_campaign={campaignname}&utm_term={keyword}&utm_content={creative}",
  meta: "utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{adset.name}}&utm_term={{ad.name}}",
  tiktok: "utm_source=tiktok&utm_medium=paid_social&utm_campaign=__CAMPAIGN_NAME__&utm_content=__CID_NAME__",
  linkedin: "utm_source=linkedin&utm_medium=paid_social&utm_campaign=[campaign]&utm_content=[ad]",
};
export const EVENTS = [
  ["page_view", "Every page", "Automatic in GA4"],
  ["view_item", "Product page", "item_id, item_name, price"],
  ["add_to_cart", "Add to cart click", "item_id, quantity, value"],
  ["begin_checkout", "Checkout opened", "value, items"],
  ["purchase", "Order confirmed", "transaction_id, value, currency, items"],
  ["quiz_start", "Skin quiz started", "quiz_id"],
  ["quiz_complete", "Skin quiz finished", "quiz_id, result"],
  ["email_signup", "Newsletter / discount form", "form_location"],
  ["sample_request", "Sample or kit requested", "item_id"],
  ["lead_submit", "Wholesale / B2B form", "form_id, lead_type"],
] as const;

export function utmBuilder(d: Data): SkillResult {
  const plan = d.campaign_plan ?? [];
  if (!plan.length) return empty("No campaign plan yet.");
  const rows = plan.map((p) => {
    const ch = str(p, "channel").toLowerCase();
    const [source, medium] = SRC[ch] ?? [slug(ch), "referral"];
    const month = str(p, "launch").slice(0, 7).replace("-", "");
    const campaign = [slug(str(p, "campaign")), slug(str(p, "geo") || "us").replace(/\+/g, "_"), month, slug(str(p, "audience")), slug(str(p, "offer") || "no_offer")].filter(Boolean).join("-");
    const content = slug(str(p, "creative") || "default");
    const url = str(p, "url");
    const qs = `utm_source=${source}&utm_medium=${medium}&utm_campaign=${campaign}&utm_content=${content}`;
    return { campaign: str(p, "campaign"), channel: str(p, "channel"), source, medium, utm_campaign: campaign, content, full: `${url}${url.includes("?") ? "&" : "?"}${qs}`, dynamic: DYNAMIC[source] ?? "" };
  });
  const issues: Finding[] = [];
  const long = rows.filter((r) => r.utm_campaign.length > 100);
  if (long.length) issues.push({ severity: "medium", title: `${long.length} campaign names are long`, detail: "GA4 truncates very long values in some reports. Shorten the audience or offer part." });
  const badUrl = plan.filter((p) => !/^https?:\/\//.test(str(p, "url")));
  if (badUrl.length) issues.push({ severity: "high", title: `${badUrl.length} rows have no full landing URL`, detail: "UTMs only work on a full https:// address." });
  return {
    summary: `${rows.length} tagged links built to one convention: lowercase, underscores inside a part, hyphens between parts, and campaign = name-geo-yyyymm-audience-offer. Paste the dynamic templates into each ad platform so every new ad is tagged automatically.`,
    kpis: [
      { label: "Links built", value: String(rows.length) },
      { label: "Channels", value: String(new Set(rows.map((r) => r.source)).size) },
      { label: "GA4 events specified", value: String(EVENTS.length) },
    ],
    findings: [
      ...issues,
      { severity: "low", title: "Turn on auto-tagging in Google Ads and keep the UTMs", detail: "Auto-tagging (gclid) feeds Google's own reporting; the UTMs make the same traffic readable in GA4 and Shopify." },
      { severity: "low", title: "Use the dynamic template in Meta's URL parameters field", detail: "Ad set and ad names flow in automatically, so they must follow the naming convention (see Naming conventions)." },
    ],
    blocks: [
      { kind: "table", title: "Tagged links", columns: [{ key: "campaign", label: "Campaign" }, { key: "channel", label: "Channel" }, { key: "source", label: "utm_source" }, { key: "medium", label: "utm_medium" }, { key: "utm_campaign", label: "utm_campaign" }, { key: "content", label: "utm_content" }], rows },
      { kind: "table", title: "Full URLs", columns: [{ key: "channel", label: "Channel" }, { key: "full", label: "URL" }], rows: rows.map((r) => ({ channel: r.channel, full: r.full })) },
      { kind: "table", title: "Dynamic templates (paste once per platform)", columns: [{ key: "p", label: "Platform" }, { key: "t", label: "Tracking template / URL parameters" }], rows: Object.entries(DYNAMIC).map(([p, t]) => ({ p, t })) },
      { kind: "table", title: "GA4 events", note: "snake_case, starts with a letter, max 40 characters, no ga_/google_/firebase_ prefixes.", columns: [{ key: "e", label: "Event" }, { key: "when", label: "When it fires" }, { key: "params", label: "Parameters" }], rows: EVENTS.map(([e, when, params]) => ({ e, when, params })) },
    ],
    downloads: [{ name: "Tagged links", filename: "utm-links.csv", rows: rows.map((r) => ({ Campaign: r.campaign, Channel: r.channel, utm_source: r.source, utm_medium: r.medium, utm_campaign: r.utm_campaign, utm_content: r.content, URL: r.full })) }],
  };
}

// ---- Naming convention ------------------------------------------------------------------------
type Parts = { platform: string; objective: string; funnel: string; targeting: string; theme: string; geo: string };
export function parseName(name: string, platform: string, extra = ""): Parts {
  const s = `${name} ${extra}`.toLowerCase();
  const plat = /google/i.test(platform) ? "GG" : /meta|facebook/i.test(platform) ? "META" : platform.slice(0, 4).toUpperCase();
  const funnel = /retarget|remarket|cart|visitor|brand\b|^brand/.test(s) ? "BOF" : /pmax|performance max|nb |non.?brand|search/.test(s) ? "MOF" : "TOF";
  const targeting = /pmax|performance max/.test(s) ? "PMAX" : /brand/.test(s) && !/nb\b/.test(s) ? "BRAND" : /lal|lookalike/.test(s) ? "LAL" : /interest/.test(s) ? "INT" : /retarget|visitor|cart/.test(s) ? "RT" : /broad|advantage/.test(s) ? "BROAD" : /search|nb\b/.test(s) ? "KW" : "MIX";
  const theme = name.split(/[|_\-]/).map((x) => x.trim()).filter((x) => x && !/^(nb|search|brand|pmax|prospecting|retargeting|meta|google|campaign)$/i.test(x)).map((x) => x.replace(/[^A-Za-z0-9 ]/g, "").replace(/\s+(\w)/g, (_, c) => c.toUpperCase()).replace(/^\w/, (c) => c.toUpperCase()))[0] || (targeting === "BRAND" ? "Brand" : "All");
  return { platform: plat, objective: "SALES", funnel, targeting, theme, geo: "US" };
}
export const build = (p: Parts, extra = "") => [p.platform, p.objective, p.funnel, p.targeting, p.theme, p.geo].join("_") + (extra ? `_${extra}` : "");

export function namingConvention(d: Data): SkillResult {
  const g = [...new Set((d.google_campaigns ?? []).map((r) => str(r, "campaign")))].map((n) => ({ platform: "Google Ads", level: "Campaign", old: n, parts: parseName(n, "Google") }));
  const metaRows = d.meta_ads ?? [];
  const mc = [...new Set(metaRows.map((r) => str(r, "campaign")))].map((n) => ({ platform: "Meta Ads", level: "Campaign", old: n, parts: parseName(n, "Meta") }));
  const ms = [...new Map(metaRows.map((r) => [str(r, "ad_set"), r] as [string, Row])).values()].map((r) => ({ platform: "Meta Ads", level: "Ad set", old: str(r, "ad_set"), parts: parseName(str(r, "ad_set"), "Meta", str(r, "campaign")) }));
  const all = [...g, ...mc, ...ms];
  if (!all.length) return empty("No campaigns to rename yet.");
  const renames = all.map((x) => ({ ...x, next: build(x.parts) }));
  // Make names unique
  const seen = new Map<string, number>();
  for (const r of renames) { const k = r.next; const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); if (n > 1) r.next = `${k}_${n}`; }
  const messy = all.filter((x) => /final|new|copy|test\d|v\d/i.test(x.old) || x.old.includes(" | ") === false && x.old.includes("_") === false).length;
  return {
    summary: `One convention for every platform: Platform_Objective_Funnel_Targeting_Theme_Geo (for example ${renames[1]?.next ?? renames[0].next}). Every part is filterable in Ads Manager, Google Ads and GA4, and it matches the UTM campaign names. ${renames.length} campaigns and ad sets have a new name ready.`,
    kpis: [
      { label: "Names to change", value: String(renames.filter((r) => r.old !== r.next).length) },
      { label: "Platforms", value: String(new Set(all.map((x) => x.platform)).size) },
      { label: "Name styles in use today", value: String(new Set(all.map((x) => (x.old.includes("|") ? "pipe" : x.old.includes("_") ? "underscore" : "space"))).size), hint: messy ? `${messy} with "final", "v2" or no separators` : undefined },
    ],
    findings: [
      { severity: "medium", title: "Rename in place, don't rebuild", detail: "Renaming a campaign keeps its history and learning. Do Google and Meta the same day so reports line up." },
      { severity: "low", title: "Lock the vocabulary", detail: "Only use the values in the reference sheet below. A new value (a new market, a new objective) gets added to the sheet first." },
    ],
    blocks: [
      { kind: "table", title: "The format", columns: [{ key: "part", label: "Part" }, { key: "values", label: "Allowed values" }, { key: "why", label: "Lets you filter by" }],
        rows: [
          { part: "Platform", values: "GG, META, TT, LI, RD", why: "Cross-platform reports" },
          { part: "Objective", values: "SALES, LEADS, AWARE, TRAFFIC", why: "What the campaign optimises for" },
          { part: "Funnel", values: "TOF (prospecting), MOF (consideration / non-brand), BOF (brand, retargeting)", why: "Funnel-stage spend and ROAS" },
          { part: "Targeting", values: "BROAD, INT, LAL, RT, KW, BRAND, PMAX", why: "Which targeting works" },
          { part: "Theme", values: "Product or keyword theme in CamelCase (VitaminCSerum, Moisturizer)", why: "Product-level results" },
          { part: "Geo", values: "US, CA, UK, EU, GLOBAL", why: "Market comparisons" },
        ] },
      { kind: "table", title: "Rename list", columns: [{ key: "platform", label: "Platform" }, { key: "level", label: "Level" }, { key: "old", label: "Current name" }, { key: "next", label: "New name" }], rows: renames.map((r) => ({ platform: r.platform, level: r.level, old: r.old, next: r.next })) },
      { kind: "text", title: "Ads", body: ["Ad names: Format_Hook_Version (for example VID_TextureCloseUp_v2). These flow into utm_term through Meta's dynamic parameters, so creative results show up in GA4 too."] },
    ],
    downloads: [{ name: "Bulk rename list", filename: "rename-list.csv", rows: renames.map((r) => ({ Platform: r.platform, Level: r.level, "Current name": r.old, "New name": r.next })) }],
  };
}
