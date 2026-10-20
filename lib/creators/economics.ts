// Creator results (PRD F6 6.7 + release 4 basics): what each creator partnership cost, what it sold,
// what it actually contributed, and what to do next. Pure code, unit-tested. Every number says where it
// comes from; estimates are labelled as estimates; incrementality is never claimed without a test.

export type CreatorInput = {
  handle: string;
  /** From the brand's TikTok Shop video export (newest upload per video), matched by username. */
  videos: { views: number; gmv: number; orders: number | null; product_id: string | null }[];
  /** Committed samples (approved or further, not cancelled). */
  samples: { product_cost: number; shipping_cost: number }[];
  /** Payments the brand recorded (fees, bonuses, paid amplification, commission actually paid). */
  payments: { kind: "flat_fee" | "bonus" | "amplification" | "commission" | "other" | "correction"; amount: number }[];
  /** Commission % from the creator's campaign, used only when no actual commission was recorded. */
  commissionPct: number | null;
  /** Brand's TikTok Shop fee % (0 when not set). */
  shopFeePct: number;
  /** Unit cost per product (cents) for the products they sold; missing = unknown. */
  unitCostCents: Map<string, number | null>;
  /** Activity facts. */
  contacted: boolean; replied: boolean; accepted: boolean; posted: boolean; posts: number;
  /** The brand's typical GMV per 1,000 views (median across its sold videos), if known. */
  typicalPer1k: number | null;
  /** Evidence from a controlled test (none yet unless the brand ran one). */
  incrementalityTested: boolean;
};

export type CreatorResult = {
  activity: { contacted: boolean; replied: boolean; accepted: boolean; posted: boolean; posts: number };
  costs: { samples: number; fees: number; amplification: number; commission: number; commissionEstimated: boolean; total: number };
  sales: { gmv: number; views: number; orders: number; per1k: number | null; vsTypical: number | null };
  contribution: { value: number | null; productCost: number | null; shopFees: number; missingUnitCost: boolean; roi: number | null };
  incrementality: "untested" | "tested";
  recommendation: { action: "too_early" | "wait" | "keep" | "renegotiate" | "new_direction" | "stop"; title: string; why: string };
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const round = (n: number) => Math.round(n * 100) / 100;
export const MIN_VIEWS = 5000;

export function creatorResult(i: CreatorInput): CreatorResult {
  const gmv = sum(i.videos.map((v) => v.gmv));
  const views = sum(i.videos.map((v) => v.views));
  const orders = sum(i.videos.map((v) => v.orders ?? 0));
  const per1k = views > 0 ? (gmv / views) * 1000 : null;
  const vsTypical = per1k !== null && i.typicalPer1k ? per1k / i.typicalPer1k : null;

  const samples = sum(i.samples.map((s) => s.product_cost + s.shipping_cost));
  const fees = sum(i.payments.filter((p) => p.kind === "flat_fee" || p.kind === "bonus" || p.kind === "other" || p.kind === "correction").map((p) => p.amount));
  const amplification = sum(i.payments.filter((p) => p.kind === "amplification").map((p) => p.amount));
  const paidCommission = i.payments.filter((p) => p.kind === "commission");
  const commissionEstimated = paidCommission.length === 0;
  const commission = commissionEstimated ? (gmv * (i.commissionPct ?? 0)) / 100 : sum(paidCommission.map((p) => p.amount));
  const total = samples + fees + amplification + commission;

  // Cost of the goods they sold: orders × unit cost, per product; unknown when any sold product has no unit cost.
  let productCost: number | null = 0;
  let missingUnitCost = false;
  for (const v of i.videos) {
    if (!v.gmv) continue;
    const uc = v.product_id ? i.unitCostCents.get(v.product_id) ?? null : null;
    if (uc === null || v.orders === null) { missingUnitCost = true; continue; }
    productCost = (productCost ?? 0) + (uc / 100) * v.orders;
  }
  if (missingUnitCost && gmv > 0) productCost = null;
  const shopFees = (gmv * i.shopFeePct) / 100;
  const value = productCost === null ? null : gmv - shopFees - productCost - total;
  const roi = value !== null && total > 0 ? (value + total) / total : null;

  // What to do next.
  let rec: CreatorResult["recommendation"];
  if (!i.posted) {
    rec = i.accepted
      ? { action: "wait", title: "Wait for their first post", why: total > 0 ? `You've invested $${total.toFixed(0)} so far. Check in kindly; posting is up to them unless they agreed to a deliverable.` : "Nothing spent yet." }
      : { action: "wait", title: "Not active yet", why: i.contacted ? "Contacted, not yet working together." : "Not contacted yet." };
  } else if (views < MIN_VIEWS) {
    rec = { action: "too_early", title: "Too early to tell", why: `Only ${views.toLocaleString("en-US")} views on their videos in your sales export so far. Upload a fresh export in a week or two.` };
  } else if (value !== null && value > 0 && (roi ?? 0) >= 1.5) {
    rec = { action: "keep", title: "Keep working together", why: `They contributed $${value.toFixed(0)} after all costs (${(roi ?? 0).toFixed(1)}× what you put in). Offer a new product or idea.` };
  } else if (gmv > 0 && value !== null && value <= 0 && commission + fees > 0.5 * gmv) {
    rec = { action: "renegotiate", title: "Renegotiate the terms", why: `Their videos sell ($${gmv.toFixed(0)}), but fees and commission eat ${(((commission + fees) / gmv) * 100).toFixed(0)}% of it.` };
  } else if (gmv === 0 && i.posts >= 2 && total > 0) {
    rec = { action: "stop", title: "Stop investing for now", why: `${i.posts} posts and ${views.toLocaleString("en-US")} views with no sales, after $${total.toFixed(0)} spent.` };
  } else if (vsTypical !== null && vsTypical < 0.5 && i.posts < 3) {
    rec = { action: "new_direction", title: "Try a new creative direction", why: `Their videos sell ${vsTypical.toFixed(1)}× your typical video. Brief them on a different idea before deciding.` };
  } else if (value === null) {
    rec = { action: "too_early", title: "Add unit costs to judge profit", why: "Their sales are known, but some products have no unit cost, so profit can't be worked out yet (Economics tab)." };
  } else {
    rec = { action: "new_direction", title: "Try a new creative direction", why: value > 0 ? "Profitable, but only just. Test a stronger idea." : "Not paying back yet. Test a different idea before investing more." };
  }

  return {
    activity: { contacted: i.contacted, replied: i.replied, accepted: i.accepted, posted: i.posted, posts: i.posts },
    costs: { samples: round(samples), fees: round(fees), amplification: round(amplification), commission: round(commission), commissionEstimated, total: round(total) },
    sales: { gmv: round(gmv), views, orders, per1k: per1k === null ? null : round(per1k), vsTypical: vsTypical === null ? null : round(vsTypical) },
    contribution: { value: value === null ? null : round(value), productCost: productCost === null ? null : round(productCost), shopFees: round(shopFees), missingUnitCost, roi: roi === null ? null : round(roi) },
    incrementality: i.incrementalityTested ? "tested" : "untested",
    recommendation: rec,
  };
}

/** Portfolio numbers from PRD 6.11 (north star + a few funnel efficiencies). */
export function portfolio(results: CreatorResult[]) {
  const activated = results.filter((r) => r.activity.posted);
  const profitable = activated.filter((r) => (r.contribution.value ?? 0) > 0);
  const spend = sum(results.map((r) => r.costs.total));
  return {
    activated: activated.length,
    profitableActivated: profitable.length,
    costPerPublisher: activated.length ? round(spend / activated.length) : null,
    totalSpend: round(spend),
    totalGmv: round(sum(results.map((r) => r.sales.gmv))),
    totalContribution: results.some((r) => r.contribution.value === null && r.sales.gmv > 0) ? null : round(sum(results.map((r) => r.contribution.value ?? 0))),
  };
}
