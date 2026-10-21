// Step 46: "What sells in skincare". Pure helpers: turn the videos credited with units (Step 45) plus their labels
// into units sold per 1,000 views by label (hook, format, creator type, length…), and the text block weekly
// briefs get. No network or database code, so it runs in the unit tests.

import { TAXONOMY } from "../content/tags.ts";

export const MARKET_LABEL_BATCH = 10;
/** Most videos labelled per run (Haiku, about $0.002 each). */
export const MAX_LABELS_PER_RUN = 100;
/** Budget guess per labelling batch, used only for the cap check. */
export const EST_LABEL_BATCH_USD = 0.03;
/** A label needs this many videos and views before it counts as more than an early signal. */
export const SOLID = { videos: 5, views: 50_000 } as const;

export type LabelledVideo = {
  video_id: string;
  units: number; // estimated units moved (sum over jumps and products)
  views: number | null;
  duration_s: number | null;
  author_followers: number | null;
  tags: {
    hook_type: string | null; format: string | null; demo_style: string | null; cta: string | null;
    creator_type: string | null; tone: string | null; claim_types: string[]; has_discount: boolean | null;
  } | null;
};

export const MARKET_DIMENSIONS = {
  hook_type: "Hook", format: "Format", demo_style: "Demo", creator_type: "Creator type", creator_size: "Creator size",
  length: "Length", tone: "Tone", cta: "Call to action", claim_types: "Claim type", has_discount: "Discount mentioned",
} as const;
export type MarketDim = keyof typeof MARKET_DIMENSIONS;

export function lengthBucket(s: number | null): string | null {
  if (s === null || !Number.isFinite(s) || s <= 0) return null;
  return s < 15 ? "under_15s" : s < 30 ? "15_30s" : s < 60 ? "30_60s" : "over_60s";
}
export function sizeBucket(f: number | null): string | null {
  if (f === null || !Number.isFinite(f) || f < 0) return null;
  return f < 10_000 ? "under_10k" : f < 100_000 ? "10k_100k" : f < 1_000_000 ? "100k_1m" : "over_1m";
}
const EXTRA: Record<string, Record<string, string>> = {
  length: { under_15s: "Under 15 seconds", "15_30s": "15–30 seconds", "30_60s": "30–60 seconds", over_60s: "Over 60 seconds" },
  creator_size: { under_10k: "Under 10k followers", "10k_100k": "10k–100k followers", "100k_1m": "100k–1M followers", over_1m: "Over 1M followers" },
  has_discount: { true: "Yes", false: "No" },
};
export const marketLabel = (dim: MarketDim, v: string) => EXTRA[dim]?.[v] ?? (TAXONOMY as Record<string, Record<string, string>>)[dim]?.[v] ?? v;

function valuesOf(dim: MarketDim, v: LabelledVideo): string[] {
  const t = v.tags;
  switch (dim) {
    case "length": { const b = lengthBucket(v.duration_s); return b ? [b] : []; }
    case "creator_size": { const b = sizeBucket(v.author_followers); return b ? [b] : []; }
    case "claim_types": return [...new Set(t?.claim_types ?? [])];
    case "has_discount": return t?.has_discount === null || t?.has_discount === undefined ? [] : [String(t.has_discount)];
    default: { const x = t?.[dim]; return x ? [x] : []; }
  }
}

export type MarketPattern = {
  dimension: MarketDim; value: string; videos: number; views: number; units: number;
  per1k: number; lift: number | null; solid: boolean;
};

/** Units per 1,000 views for every label value, best first within each dimension. */
export function marketPatterns(videos: LabelledVideo[]): { overallPer1k: number | null; videos: number; labelled: number; patterns: MarketPattern[] } {
  const usable = videos.filter((v) => (v.views ?? 0) > 0 && v.units >= 0);
  const totViews = usable.reduce((s, v) => s + (v.views ?? 0), 0);
  const totUnits = usable.reduce((s, v) => s + v.units, 0);
  const overall = totViews > 0 ? (totUnits / totViews) * 1000 : null;
  const patterns: MarketPattern[] = [];
  for (const dim of Object.keys(MARKET_DIMENSIONS) as MarketDim[]) {
    const by = new Map<string, { videos: number; views: number; units: number }>();
    for (const v of usable) {
      for (const val of valuesOf(dim, v)) {
        const cur = by.get(val) ?? { videos: 0, views: 0, units: 0 };
        cur.videos += 1; cur.views += v.views ?? 0; cur.units += v.units;
        by.set(val, cur);
      }
    }
    const rows = [...by.entries()].map(([value, a]) => {
      const per1k = (a.units / a.views) * 1000;
      return {
        dimension: dim, value, videos: a.videos, views: a.views, units: Math.round(a.units * 10) / 10,
        per1k: Math.round(per1k * 100) / 100, lift: overall && overall > 0 ? Math.round((per1k / overall - 1) * 100) / 100 : null,
        solid: a.videos >= SOLID.videos && a.views >= SOLID.views,
      };
    });
    patterns.push(...rows.sort((a, b) => Number(b.solid) - Number(a.solid) || b.per1k - a.per1k));
  }
  return { overallPer1k: overall === null ? null : Math.round(overall * 100) / 100, videos: usable.length, labelled: usable.filter((v) => v.tags).length, patterns };
}

/** Is this product skincare (so the skincare market patterns are relevant to its briefs)? */
export const isSkincare = (category: string | null, name: string | null) =>
  /skin|serum|moistu?ri[sz]|cleans|sunscreen|\bspf\b|toner|face mask|sheet mask|eye cream|acne|retinol|niacinamide|exfoli|facial|essence|hyaluronic|vitamin c/i.test(`${category ?? ""} ${name ?? ""}`);

/** The <market_patterns> block for weekly briefs: solid patterns only, clearly marked as public estimates. */
export function marketBlock(m: ReturnType<typeof marketPatterns>, perDim = 3): string | null {
  const solid = m.patterns.filter((p) => p.solid && p.lift !== null);
  if (m.overallPer1k === null || solid.length === 0) return null;
  const lines: string[] = [];
  for (const dim of Object.keys(MARKET_DIMENSIONS) as MarketDim[]) {
    for (const p of solid.filter((x) => x.dimension === dim).slice(0, perDim)) {
      lines.push(`${MARKET_DIMENSIONS[dim]} = ${marketLabel(dim, p.value)} | ${p.videos} videos, ${p.views.toLocaleString("en-US")} views | ${p.per1k} units per 1k views | ${p.lift! >= 0 ? "+" : ""}${Math.round(p.lift! * 100)}% vs skincare average`);
    }
  }
  return `<market_patterns>
Public estimate across TikTok Shop skincare (not this brand's sales): units sold per 1,000 views for videos Meravo linked to sales jumps. ${m.videos} videos, average ${m.overallPer1k} units per 1k views.
${lines.map((l, i) => `${i + 1}. ${l}`).join("\n")}
</market_patterns>`;
}
