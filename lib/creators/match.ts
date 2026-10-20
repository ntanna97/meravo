// Creator shortlist (PRD F6 6.1). Scores the creators behind this brand's library videos
// against one approved creative idea. Pure code, no AI, no network.

import { TAXONOMY } from "../content/tags.ts";

export const STAGES = {
  found: "Found",
  reviewed: "Reviewed",
  invited: "Invited",
  replied: "Replied",
  accepted: "Accepted",
  sample_sent: "Sample sent",
  sample_delivered: "Sample delivered",
  posted: "Posted",
  measured: "Measured",
  declined: "Declined / not a fit",
} as const;
export type Stage = keyof typeof STAGES;
export const CONTACTED: Stage[] = ["invited", "replied", "accepted", "sample_sent", "sample_delivered", "posted", "measured"];

export type CandidateVideo = {
  id: string; engagement_rate: number | null; views: number | null; caption: string | null;
  hook_type: string | null; format: string | null; demo_style: string | null;
  creator_type: string | null; product_category: string | null;
};
export type Candidate = {
  handle: string; name: string | null; followers: number | null; verified: boolean | null;
  is_seller: boolean | null; bio: string | null; videos: CandidateVideo[];
};
export type IdeaForMatch = { hook_type: string | null; format: string | null; demo_style: string | null };
export type Match = {
  handle: string; score: number; tier: Tier; reasons: string[]; evidence_video_ids: string[];
  median_er: number | null; videos: number;
};
export type Tier = "nano" | "micro" | "mid" | "macro" | "mega" | "unknown";

export const TIERS: Record<Tier, string> = {
  nano: "Nano (under 10k)", micro: "Micro (10k–100k)", mid: "Mid (100k–500k)", macro: "Macro (500k–1M)",
  mega: "Mega (1M+)", unknown: "Size unknown",
};

export function tierOf(followers: number | null): Tier {
  if (followers === null || followers === undefined) return "unknown";
  if (followers < 10_000) return "nano";
  if (followers < 100_000) return "micro";
  if (followers < 500_000) return "mid";
  if (followers < 1_000_000) return "macro";
  return "mega";
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const lab = (dim: "hook_type" | "format" | "demo_style" | "creator_type", v: string | null) =>
  v ? ((TAXONOMY[dim] as Record<string, string>)[v] ?? v) : "–";
const PROS = new Set(["esthetician", "dermatologist", "chemist"]);
const sameCategory = (a: string | null, b: string | null) => {
  if (!a || !b) return false;
  const x = a.toLowerCase().trim(), y = b.toLowerCase().trim();
  return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x));
};

/** PRD F6 6.1 weights (product hypotheses; validate against real creator outcomes). Sum = 100. */
export const WEIGHTS = { product: 25, selling: 25, creative: 20, engagement: 10, commercial: 10, relationship: 10 } as const;
export type Dimension = keyof typeof WEIGHTS;
export const DIMENSIONS: Record<Dimension, string> = {
  product: "Product and audience fit",
  selling: "Selling history",
  creative: "Fit with the idea",
  engagement: "Engagement and consistency",
  commercial: "Likely cost",
  relationship: "Relationship history",
};
export type Breakdown = Record<Dimension, number>;
/** What this brand already knows about a creator. */
export type History = "posted" | "accepted" | "replied" | "contacted" | "declined" | "none";
export type ScoreContext = {
  /** Sales from the brand's TikTok Shop video export, by lowercase handle. */
  sales?: Map<string, { views: number; gmv: number }>;
  /** Typical GMV per 1,000 views across the brand's sold videos. */
  salesMedianPer1k?: number | null;
  history?: Map<string, History>;
  /** Handles on the do-not-contact list: never recommended. */
  excluded?: Set<string>;
};
const COST_BY_TIER: Record<Tier, number> = { nano: 9, micro: 10, mid: 7, macro: 4, mega: 2, unknown: 5 };
const HISTORY_POINTS: Record<History, number> = { posted: 10, accepted: 8, replied: 6, none: 5, contacted: 4, declined: 1 };
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Score 0–100 in six parts (WEIGHTS), for one product and idea. Every reason is a fact from data
 * Meravo holds; "Likely cost" is an estimate from audience size and says so.
 * Brand accounts and do-not-contact creators are left out.
 */
export function scoreCreators(
  candidates: Candidate[],
  idea: IdeaForMatch,
  productCategory: string | null,
  libraryMedianEr: number | null,
  limit = 25,
  ctx: ScoreContext = {},
): (Match & { breakdown: Breakdown })[] {
  const out: (Match & { breakdown: Breakdown })[] = [];
  for (const c of candidates) {
    const vids = c.videos;
    if (!vids.length || !c.handle) continue;
    if (ctx.excluded?.has(c.handle.toLowerCase())) continue;
    const brandShare = vids.filter((v) => v.creator_type === "brand_account").length / vids.length;
    if (brandShare >= 0.5) continue;

    const reasons: string[] = [];
    const share = (pred: (v: CandidateVideo) => boolean) => vids.filter(pred).length / vids.length;
    const count = (f: number) => Math.round(f * vids.length);

    // 1. Product and audience fit: they post about this category; pros add trust.
    let product: number;
    if (productCategory) {
      const fCat = share((v) => sameCategory(v.product_category, productCategory));
      const inBio = !!c.bio && productCategory.trim().length > 2 && c.bio.toLowerCase().includes(productCategory.toLowerCase().trim());
      product = 18 * fCat + (inBio ? 4 : 0);
      if (fCat > 0) reasons.push(`Posts about ${productCategory.toLowerCase()}`);
      if (inBio) reasons.push(`Mentions ${productCategory.toLowerCase()} in their bio`);
    } else {
      product = 11;
      reasons.push("Your product has no category yet, so category fit wasn't scored");
    }
    const proType = vids.map((v) => v.creator_type).find((t) => t && PROS.has(t)) ?? null;
    if (proType) { product += 3; reasons.push(`Labelled as ${lab("creator_type", proType).toLowerCase()}`); }
    product = Math.min(WEIGHTS.product, product);

    // 2. Selling history: real sales for this brand first, then "sells on TikTok Shop".
    let selling = 0;
    const s = ctx.sales?.get(c.handle.toLowerCase());
    if (s && s.views > 0) {
      const per1k = (s.gmv / s.views) * 1000;
      const base = ctx.salesMedianPer1k && ctx.salesMedianPer1k > 0 ? per1k / ctx.salesMedianPer1k : null;
      selling = base === null ? (s.gmv > 0 ? 15 : 5) : WEIGHTS.selling * clamp01((base - 0.25) / 1.75);
      reasons.push(`Sold $${s.gmv.toFixed(0)} of your products ($${per1k.toFixed(2)} per 1,000 views${base !== null ? `, ${base.toFixed(1)}× your typical video` : ""})`);
    } else if (c.is_seller) {
      selling = 8;
      reasons.push("Already sells on TikTok Shop");
    }

    // 3. Fit with the idea's format, hook and demo.
    const fFormat = idea.format ? share((v) => v.format === idea.format) : 0;
    const fHook = idea.hook_type ? share((v) => v.hook_type === idea.hook_type) : 0;
    const fDemo = idea.demo_style && idea.demo_style !== "none" ? share((v) => v.demo_style === idea.demo_style) : 0;
    if (fFormat > 0) reasons.push(`${count(fFormat)} of ${vids.length} videos are ${lab("format", idea.format)} (the idea's format)`);
    if (fHook > 0) reasons.push(`${count(fHook)} of ${vids.length} open with a ${lab("hook_type", idea.hook_type)} hook`);
    if (fDemo > 0) reasons.push(`${count(fDemo)} of ${vids.length} show a ${lab("demo_style", idea.demo_style)} demo`);
    const creative = (WEIGHTS.creative * (15 * fFormat + 10 * fHook + 15 * fDemo)) / 40;

    // 4. Engagement vs the library, and consistency.
    const ers = vids.map((v) => v.engagement_rate).filter((x): x is number => x !== null);
    const med = median(ers);
    let engagement = 0;
    if (med !== null && libraryMedianEr && libraryMedianEr > 0) {
      const ratio = med / libraryMedianEr;
      engagement = 7 * clamp01((ratio - 0.5) / 1.5);
      reasons.push(`Typical engagement ${(med * 100).toFixed(1)}%, ${ratio.toFixed(1)}× your library's typical video`);
    }
    if (ers.length >= 3 && med && med > 0) {
      const lo = Math.min(...ers) / med;
      engagement += lo >= 0.5 ? 3 : 1.5;
      if (lo >= 0.5) reasons.push("Consistent: no video far below their usual");
    } else if (ers.length === 2) engagement += 1;
    if (vids.length < 2) reasons.push("Only 1 video in your library, so this is a weak signal");
    if (c.verified) reasons.push("Verified account");

    // 5. Likely cost (estimate from audience size).
    const tier = tierOf(c.followers);
    const commercial = COST_BY_TIER[tier];
    if (tier === "nano" || tier === "micro") reasons.push(`${TIERS[tier]}: usually affordable for samples and commission (estimate)`);
    if (tier === "macro" || tier === "mega") reasons.push(`${TIERS[tier]}: likely to ask for a fee (estimate)`);

    // 6. Relationship history with this brand.
    const h = ctx.history?.get(c.handle.toLowerCase()) ?? "none";
    const relationship = HISTORY_POINTS[h];
    if (h === "posted") reasons.push("Has posted for you before");
    else if (h === "accepted") reasons.push("Accepted a collaboration with you before");
    else if (h === "replied") reasons.push("Replied to you before");
    else if (h === "contacted") reasons.push("Contacted before without a reply");
    else if (h === "declined") reasons.push("Declined or wasn't a fit before");

    const breakdown: Breakdown = {
      product: Math.round(product), selling: Math.round(selling), creative: Math.round(creative),
      engagement: Math.round(engagement), commercial, relationship,
    };
    const score = Math.min(100, Object.values(breakdown).reduce((a, b) => a + b, 0));
    const evidence = [...vids]
      .sort((a, b) => {
        const m = (v: CandidateVideo) => Number(v.format === idea.format) + Number(v.hook_type === idea.hook_type) + Number(v.demo_style === idea.demo_style);
        return m(b) - m(a) || (b.engagement_rate ?? 0) - (a.engagement_rate ?? 0);
      })
      .slice(0, 3)
      .map((v) => v.id);
    out.push({ handle: c.handle, score, tier, reasons, evidence_video_ids: evidence, median_er: med, videos: vids.length, breakdown });
  }
  return out.sort((a, b) => b.score - a.score || (b.median_er ?? 0) - (a.median_er ?? 0)).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Outreach + brief drafts (templates; the brand edits and approves them)
// ---------------------------------------------------------------------------
export type DraftInput = {
  creatorName: string | null; handle: string; brandName: string; productName: string;
  idea: IdeaForMatch & { title: string; example_hook_line: string | null; creative_outline: string | null; cta: string | null };
  verifiedClaims: string[]; banned: string[]; tone: string | null;
};

export function draftOutreach(d: DraftInput): string {
  const hi = d.creatorName?.trim() || `@${d.handle}`;
  return [
    `Hi ${hi}!`,
    "",
    `We're ${d.brandName}. We love your ${lab("format", d.idea.format).toLowerCase()} videos and think you'd be a great fit for ${d.productName}.`,
    `We're testing a ${lab("hook_type", d.idea.hook_type).toLowerCase()} hook with a ${lab("demo_style", d.idea.demo_style).toLowerCase()} demo, which is very much your style.`,
    "",
    "Would you be open to trying it? We'd send you a free sample, and [ADD YOUR OFFER: flat fee / commission % / both].",
    "",
    "If you're interested, reply here and we'll share a short brief.",
    "",
    `Thanks!\n${d.brandName}`,
  ].join("\n");
}

export function draftBrief(d: DraftInput): string {
  const lines = [
    `Product: ${d.productName}`,
    `Idea: ${d.idea.title}`,
    `Hook: ${lab("hook_type", d.idea.hook_type)}${d.idea.example_hook_line ? ` (e.g. "${d.idea.example_hook_line}")` : ""}`,
    `Format: ${lab("format", d.idea.format)} · Demo: ${lab("demo_style", d.idea.demo_style)}`,
  ];
  if (d.idea.creative_outline) lines.push(`Outline: ${d.idea.creative_outline}`);
  lines.push(`Call to action: ${d.idea.cta ? ((TAXONOMY.cta as Record<string, string>)[d.idea.cta] ?? d.idea.cta) : "Shop link"}`);
  if (d.tone) lines.push(`Tone: ${d.tone}`);
  lines.push(
    "",
    "What you can say about the product (and only this):",
    ...(d.verifiedClaims.length ? d.verifiedClaims.map((c) => `- ${c}`) : ["- No product claims yet. Talk about your own experience only."]),
    "",
    "Please don't say:",
    "- Anything medical (cures, treats, heals, prescription-strength) or \"clinically proven\" unless listed above.",
    ...d.banned.slice(0, 20).map((b) => `- "${b}"`),
    "",
    "Please tag the product with the TikTok Shop link and disclose the partnership (#ad or the paid-partnership label).",
  );
  return lines.join("\n");
}

/** CSV export of a shortlist (Excel-safe: quotes, and no formulas from creator text). */
export function toCsv(rows: Record<string, string | number | null>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const cell = (v: string | number | null) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n");
}
