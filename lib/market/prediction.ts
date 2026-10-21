// Step 50: did the "Will this sell?" score get it right on the brand's OWN sales? For each idea, compare the score it
// was given when written (stored, so no hindsight) with how its creators' videos actually sold, measured as sales
// per 1,000 views against the brand's average for its other videos. Pure maths, unit-tested.

/** An idea's videos need this many views in total before we judge it. */
export const MIN_VIEWS = 10_000;

export type ShopVideo = { tiktok_id: string | null; views: number; gmv: number };
export type PredictionCheck =
  | { status: "not_scored"; predicted: number | null }
  | { status: "no_posts"; predicted: number | null }
  | { status: "no_sales_data"; predicted: number | null }
  | { status: "too_early"; predicted: number | null; videos: number; views: number }
  | { status: "ready"; predicted: number | null; videos: number; views: number; gmv: number; actual: number; verdict: "right" | "wrong" | null };

/**
 * predicted = the score stored when the idea was written (null for ideas written before scores existed).
 * postIds = TikTok ids of the creator posts recorded for this idea. shop = the brand's TikTok Shop videos (latest upload).
 */
export function predictionCheck(predicted: number | null, postIds: string[], shop: ShopVideo[]): PredictionCheck {
  const ids = new Set(postIds.filter(Boolean));
  if (!ids.size) return predicted === null ? { status: "not_scored", predicted } : { status: "no_posts", predicted };
  const mine = shop.filter((v) => v.tiktok_id && ids.has(v.tiktok_id) && v.views > 0);
  if (!mine.length) return { status: "no_sales_data", predicted };
  const views = mine.reduce((s, v) => s + v.views, 0);
  if (views < MIN_VIEWS) return { status: "too_early", predicted, videos: mine.length, views };
  const gmv = mine.reduce((s, v) => s + v.gmv, 0);
  const others = shop.filter((v) => v.views > 0 && !(v.tiktok_id && ids.has(v.tiktok_id)));
  const oViews = others.reduce((s, v) => s + v.views, 0);
  const oGmv = others.reduce((s, v) => s + v.gmv, 0);
  if (oViews <= 0 || oGmv <= 0) return { status: "no_sales_data", predicted };
  const actual = Math.round(((gmv / views) / (oGmv / oViews)) * 100) / 100;
  const verdict = predicted === null || predicted === 1 ? null : (predicted > 1) === (actual > 1) ? "right" : "wrong";
  return { status: "ready", predicted, videos: mine.length, views, gmv: Math.round(gmv * 100) / 100, actual, verdict };
}

/** Across all ideas with results: how often the score called above/below average right, and its biggest misses. */
export function reportCard<T extends { title: string; check: PredictionCheck }>(ideas: T[]) {
  const judged = ideas.filter((i): i is T & { check: Extract<PredictionCheck, { status: "ready" }> } => i.check.status === "ready" && i.check.verdict !== null);
  const right = judged.filter((i) => i.check.verdict === "right").length;
  const misses = judged
    .filter((i) => i.check.verdict === "wrong")
    .sort((a, b) => Math.abs(Math.log(b.check.actual / b.check.predicted!)) - Math.abs(Math.log(a.check.actual / a.check.predicted!)))
    .slice(0, 3);
  const waiting = ideas.filter((i) => i.check.status === "too_early" || i.check.status === "no_sales_data").length;
  return { judged: judged.length, right, misses, waiting };
}
