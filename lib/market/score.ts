// Step 47: "Will this sell?" A simple, explainable score for a video idea from its style labels (hook, format,
// demo, call to action). Pure maths, no AI: each label's measured lift in units/sales per 1,000 views is shrunk
// towards "average" when it rests on few videos, the effects are added up (slightly damped, because labels
// overlap), and the result is a multiplier vs average. The brand's own sales win over the skincare market.
// backtest() checks the score against videos it hasn't seen, so we can show how often it's right.

import { marketPatterns, type LabelledVideo, type MarketPattern } from "./patterns.ts";

export const SCORE_DIMS = ["hook_type", "format", "demo_style", "cta"] as const;
export type ScoreDim = (typeof SCORE_DIMS)[number];
export const SCORE_VERSION = 1;
/** Shrinkage: a label measured on N videos keeps N / (N + PRIOR) of its lift. */
const PRIOR = 10;
/** Labels overlap (a before/after hook often comes with a before/after format), so 2+ effects are damped. */
const DAMP = 0.7;
const BRAND_MIN = { videos: 5, views: 20_000 } as const;

export type Evidence = { dimension: string; value: string; videos: number; views: number; lift: number | null; strong: boolean; source: "brand" | "market" };
export type ScorePart = Evidence & { used_lift: number };
export type SellScore = {
  multiplier: number | null; // 1.4 = 40% more units/sales per 1,000 views than average
  confidence: "high" | "medium" | "low" | "none";
  versus: "your average" | "the skincare average" | "average";
  parts: ScorePart[];
  version: number;
};

/** The brand's own sales_patterns() rows → evidence. */
export function brandEvidence(dimension: string, rows: { value: string; videos: number; views: number | string; lift: number | string | null }[]): Evidence[] {
  return rows.map((r) => {
    const views = Number(r.views);
    return { dimension, value: r.value, videos: r.videos, views, lift: r.lift === null ? null : Number(r.lift), strong: r.videos >= BRAND_MIN.videos && views >= BRAND_MIN.views, source: "brand" as const };
  });
}

/** Market patterns (Step 46) → evidence. Only "solid" rows are strong. */
export const marketEvidence = (patterns: MarketPattern[]): Evidence[] =>
  patterns.map((p) => ({ dimension: p.dimension, value: p.value, videos: p.videos, views: p.views, lift: p.lift, strong: p.solid, source: "market" as const }));

export function sellScore(idea: Partial<Record<ScoreDim, string | null>>, brand: Evidence[], market: Evidence[]): SellScore {
  const parts: ScorePart[] = [];
  for (const dim of SCORE_DIMS) {
    const v = idea[dim];
    if (!v) continue;
    const find = (list: Evidence[]) => list.find((e) => e.dimension === dim && e.value === v && e.strong && e.lift !== null);
    const e = find(brand) ?? find(market);
    if (!e) continue;
    parts.push({ ...e, used_lift: Math.round(e.lift! * (e.videos / (e.videos + PRIOR)) * 1000) / 1000 });
  }
  if (!parts.length) return { multiplier: null, confidence: "none", versus: "average", parts, version: SCORE_VERSION };
  const logSum = parts.reduce((s, p) => s + Math.log(1 + Math.max(-0.9, p.used_lift)), 0) * (parts.length > 1 ? DAMP : 1);
  const multiplier = Math.round(Math.min(4, Math.max(0.25, Math.exp(logSum))) * 100) / 100;
  const minVideos = Math.min(...parts.map((p) => p.videos));
  const confidence = parts.length >= 2 && minVideos >= 20 ? "high" : parts.length >= 2 || minVideos >= 15 ? "medium" : "low";
  const sources = new Set(parts.map((p) => p.source));
  const versus = sources.size > 1 ? "average" : sources.has("brand") ? "your average" : "the skincare average";
  return { multiplier, confidence, versus, parts, version: SCORE_VERSION };
}

export type Backtest = { checked: number; hitRate: number; beatPicked: number; beatHit: number; rankCorr: number | null };

const ranks = (xs: number[]) => {
  const idx = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
function spearman(a: number[], b: number[]): number | null {
  if (a.length < 3) return null;
  const ra = ranks(a), rb = ranks(b);
  const mean = (ra.length + 1) / 2;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < ra.length; i++) { num += (ra[i] - mean) * (rb[i] - mean); da += (ra[i] - mean) ** 2; db += (rb[i] - mean) ** 2; }
  return da && db ? Math.round((num / Math.sqrt(da * db)) * 100) / 100 : null;
}

/**
 * Leave-one-out check on the market data: for each labelled video, score it using patterns built WITHOUT it,
 * then compare with how it actually sold vs average. hitRate = share where the score got the direction right
 * (above vs below average; a coin flip is 50%). beatHit / beatPicked = of videos the score said would beat
 * average, how many did. Null until at least `min` videos could be scored.
 */
export function backtest(videos: LabelledVideo[], min = 10, maxVideos = 600): Backtest | null {
  const pool = videos.filter((v) => v.tags && (v.views ?? 0) >= 1000).slice(0, maxVideos);
  const preds: number[] = [], actuals: number[] = [];
  for (let i = 0; i < pool.length; i++) {
    const v = pool[i];
    const others = videos.filter((o) => o.video_id !== v.video_id);
    const m = marketPatterns(others);
    if (!m.overallPer1k) continue;
    const s = sellScore({ hook_type: v.tags!.hook_type, format: v.tags!.format, demo_style: v.tags!.demo_style, cta: v.tags!.cta }, [], marketEvidence(m.patterns));
    if (s.multiplier === null || s.multiplier === 1) continue;
    preds.push(s.multiplier);
    actuals.push(((v.units / v.views!) * 1000) / m.overallPer1k);
  }
  if (preds.length < min) return null;
  const hits = preds.filter((p, i) => (p > 1) === (actuals[i] > 1)).length;
  const picked = preds.map((p, i) => [p, actuals[i]] as const).filter(([p]) => p > 1);
  return {
    checked: preds.length, hitRate: Math.round((hits / preds.length) * 100) / 100,
    beatPicked: picked.length, beatHit: picked.filter(([, a]) => a > 1).length, rankCorr: spearman(preds, actuals),
  };
}

/** "Likely to sell" order: highest predicted multiplier first; unscored videos go last, most viewed first. */
export function rankBySell<T extends { views: number | null }>(rows: T[], scoreOf: (r: T) => SellScore): T[] {
  return rows
    .map((r, i) => ({ r, i, m: scoreOf(r).multiplier }))
    .sort((a, b) => (b.m ?? -1) - (a.m ?? -1) || Number(b.r.views ?? 0) - Number(a.r.views ?? 0) || a.i - b.i)
    .map((x) => x.r);
}

const DIM_NAMES: Record<ScoreDim, string> = { hook_type: "hook", format: "format", demo_style: "demo", cta: "CTA" };

/**
 * The best-scoring style combinations (and the styles that score below average), from strong evidence only.
 * Used to steer the AI towards what sells before it writes; `name` turns a label value into words.
 */
export function bestStyles(brand: Evidence[], market: Evidence[], name: (dim: ScoreDim, value: string) => string, top = 5) {
  const options = SCORE_DIMS.map((dim) => {
    const seen = new Set<string>();
    return [...brand, ...market]
      .filter((e) => e.dimension === dim && e.strong && e.lift !== null && e.lift > 0 && !seen.has(e.value) && seen.add(e.value))
      .sort((a, b) => b.lift! - a.lift!)
      .slice(0, 4)
      .map((e) => e.value as string | null)
      .concat([null]);
  });
  const combos: { idea: Partial<Record<ScoreDim, string | null>>; score: SellScore }[] = [];
  const walk = (i: number, idea: Partial<Record<ScoreDim, string | null>>) => {
    if (i === SCORE_DIMS.length) {
      const score = sellScore(idea, brand, market);
      if (score.multiplier !== null && score.multiplier > 1) combos.push({ idea, score });
      return;
    }
    for (const v of options[i]) walk(i + 1, { ...idea, [SCORE_DIMS[i]]: v });
  };
  walk(0, {});
  combos.sort((a, b) => b.score.multiplier! - a.score.multiplier! || b.score.parts.length - a.score.parts.length);
  const best = combos.slice(0, top);
  const avoid = [...brand, ...market]
    .filter((e) => (SCORE_DIMS as readonly string[]).includes(e.dimension) && e.strong && e.lift !== null && e.lift <= -0.2)
    .sort((a, b) => a.lift! - b.lift!)
    .filter((e, i, all) => all.findIndex((x) => x.dimension === e.dimension && x.value === e.value) === i)
    .slice(0, 4);
  return {
    best,
    avoid,
    text: (s: SellScore) => s.parts.map((p) => `${DIM_NAMES[p.dimension as ScoreDim]} ${name(p.dimension as ScoreDim, p.value)}`).join(" + "),
  };
}

/** The <style_scores> block for the idea and brief writers. Null when there is no strong evidence yet. */
export function styleBlock(brand: Evidence[], market: Evidence[], name: (dim: ScoreDim, value: string) => string): string | null {
  const b = bestStyles(brand, market, name);
  if (!b.best.length && !b.avoid.length) return null;
  const src = (e: { source: string }) => (e.source === "brand" ? "this brand's sales" : "skincare market estimate");
  return `<style_scores>
Meravo's "Will this sell?" score: plain maths from ${[brand.some((e) => e.strong) && "this brand's TikTok Shop sales", market.some((e) => e.strong) && "public skincare sales estimates"].filter(Boolean).join(" and ")}. 1.3× = 30% more sales per 1,000 views than average.
${b.best.length ? `Best-scoring combinations:\n${b.best.map((c, i) => `${i + 1}. ${b.text(c.score)} → ${c.score.multiplier}× (${c.score.confidence} confidence)`).join("\n")}` : "No combination scores above average yet."}
${b.avoid.length ? `Styles that score below average:\n${b.avoid.map((e) => `- ${DIM_NAMES[e.dimension as ScoreDim]} ${name(e.dimension as ScoreDim, e.value)}: ${Math.round(e.lift! * 100)}% (${e.videos} videos, ${src(e)})`).join("\n")}` : ""}
</style_scores>`.replace(/\n\n<\/style_scores>/, "\n</style_scores>");
}
