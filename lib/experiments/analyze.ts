// Reading an A/B test result against its locked plan (PRD F5). Pure code, no network.
// Rate metrics: two-proportion z-test (pooled), Wilson intervals per version, and a
// delta-method interval for the relative lift. Sales per 1,000 views: Welch t-test on daily values.
// The verdict follows the pre-registered rule: only after the full window, two-sided p < 0.05.

import type { DailyRow } from "./results.ts";

export type Verdict = "b_wins" | "a_wins" | "inconclusive" | "not_enough_data" | "too_early";
export type Arm = {
  days: number; spend: number; impressions: number; units: number; successes: number | null;
  value: number | null; low: number | null; high: number | null;
};
export type Readout = {
  metric: string;
  unitName: string;
  successName: string;
  verdict: Verdict;
  a: Arm;
  b: Arm;
  relativeLift: number | null;
  liftLow: number | null;
  liftHigh: number | null;
  pValue: number | null;
  daysObserved: number;
  daysPlanned: number;
  windowStart: string | null;
  windowEnd: string | null;
  totalSpend: number;
  warnings: { level: "stop" | "caution"; message: string }[];
};

// ---------------------------------------------------------------------------
// Small statistics helpers
// ---------------------------------------------------------------------------
/** Standard normal CDF (Abramowitz–Stegun 7.1.26 erf, |error| < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200, EPS = 3e-14, FPMIN = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}
/** Two-sided p-value for Student's t with df degrees of freedom. */
export function tTwoSidedP(t: number, df: number): number {
  if (!Number.isFinite(t) || df <= 0) return 1;
  return incompleteBeta(df / (df + t * t), df / 2, 0.5);
}

/** Wilson 95% interval for a proportion. */
export function wilson(x: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const z = 1.959964, p = x / n, z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Pooled two-proportion z-test, two-sided p-value. */
export function twoProportionP(xa: number, na: number, xb: number, nb: number): number {
  if (na <= 0 || nb <= 0) return 1;
  const p = (xa + xb) / (na + nb);
  const se = Math.sqrt(p * (1 - p) * (1 / na + 1 / nb));
  if (se === 0) return 1;
  const z = (xb / nb - xa / na) / se;
  return 2 * (1 - normalCdf(Math.abs(z)));
}

/** Relative lift of B over A with a 95% interval (delta method on the log ratio). */
export function relativeLift(xa: number, na: number, xb: number, nb: number): [number, number, number] | null {
  if (xa <= 0 || xb <= 0 || na <= 0 || nb <= 0) return null;
  const pa = xa / na, pb = xb / nb;
  const lr = Math.log(pb / pa);
  const se = Math.sqrt((1 - pa) / xa + (1 - pb) / xb);
  return [pb / pa - 1, Math.exp(lr - 1.959964 * se) - 1, Math.exp(lr + 1.959964 * se) - 1];
}

// ---------------------------------------------------------------------------
// Metric definitions: what counts as a "success" and out of what.
// ---------------------------------------------------------------------------
type Def = { unit: "impressions" | "clicks" | "views"; success: keyof DailyRow; unitName: string; successName: string };
const DEFS: Record<string, Def> = {
  ctr: { unit: "impressions", success: "clicks", unitName: "impressions", successName: "clicks" },
  hook_rate: { unit: "impressions", success: "hook_views", unitName: "impressions", successName: "2–3 second views" },
  engagement_rate: { unit: "views", success: "engagements", unitName: "video views", successName: "engagements" },
  add_to_cart_rate: { unit: "clicks", success: "add_to_carts", unitName: "clicks", successName: "adds to cart" },
  conversion_rate: { unit: "clicks", success: "conversions", unitName: "clicks", successName: "orders" },
};

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function analyzeTest(
  rows: DailyRow[],
  plan: { metric: string; days: number; startDate: string | null; maxSpendUsd: number | null },
): Readout {
  const warnings: Readout["warnings"] = [];
  const allDays = [...new Set(rows.map((r) => r.day))].sort();
  const windowStart = plan.startDate ?? allDays[0] ?? null;
  const windowEnd = windowStart ? addDays(windowStart, plan.days - 1) : null;
  const inWindow = rows.filter((r) => windowStart && windowEnd && r.day >= windowStart && r.day <= windowEnd);
  const outside = rows.length - inWindow.length;
  if (outside > 0)
    warnings.push({ level: "caution", message: `${outside} day-row(s) fall outside the planned ${plan.days}-day window (${windowStart} to ${windowEnd}) and are left out, as the plan says.` });

  const totalSpend = Math.round(inWindow.reduce((s, r) => s + r.spend, 0) * 100) / 100;
  const sumFor = (v: "A" | "B") => {
    const rs = inWindow.filter((r) => r.variant === v);
    return { rs, days: new Set(rs.map((r) => r.day)).size, spend: rs.reduce((s, r) => s + r.spend, 0), impressions: rs.reduce((s, r) => s + r.impressions, 0) };
  };
  const A = sumFor("A"), B = sumFor("B");
  const daysObserved = Math.min(A.days, B.days);

  if (plan.maxSpendUsd !== null && totalSpend > plan.maxSpendUsd * 1.05)
    warnings.push({ level: "caution", message: `Spend was $${totalSpend.toFixed(2)}, over the approved $${plan.maxSpendUsd.toFixed(2)}.` });
  if (A.days !== B.days) warnings.push({ level: "caution", message: `A has ${A.days} day(s) of data and B has ${B.days}. Missing days make the comparison less fair.` });
  // Sample-ratio check: equal budgets should give roughly equal delivery.
  const imp = A.impressions + B.impressions;
  if (imp > 0) {
    const share = A.impressions / imp;
    const z = Math.abs(share - 0.5) / Math.sqrt(0.25 / imp);
    if (Math.abs(share - 0.5) > 0.1 && z > 3.29)
      warnings.push({ level: "caution", message: `Delivery was uneven: A got ${Math.round(share * 100)}% of impressions. TikTok may have favoured one ad group, so read the result with care.` });
  }

  const empty = (d: typeof A): Arm => ({ days: d.days, spend: Math.round(d.spend * 100) / 100, impressions: d.impressions, units: 0, successes: null, value: null, low: null, high: null });
  const base = {
    metric: plan.metric, daysObserved, daysPlanned: plan.days, windowStart, windowEnd, totalSpend,
  };

  // ---- Sales per 1,000 views: Welch t-test on daily values ----
  if (plan.metric === "gmv_per_1k_views") {
    const daily = (rs: DailyRow[]) => rs.filter((r) => r.impressions > 0 && r.gmv !== null).map((r) => ((r.gmv as number) / r.impressions) * 1000);
    const da = daily(A.rs), db = daily(B.rs);
    const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
    const vari = (x: number[], m: number) => x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1);
    const a = empty(A), b = empty(B);
    a.units = A.impressions; b.units = B.impressions;
    if (da.length < 3 || db.length < 3) {
      warnings.push({ level: "stop", message: "Need at least 3 days with sales data for each version (map the sales value column)." });
      return { ...base, unitName: "impressions", successName: "sales", verdict: "not_enough_data", a, b, relativeLift: null, liftLow: null, liftHigh: null, pValue: null, warnings };
    }
    const ma = mean(da), mb = mean(db), va = vari(da, ma), vb = vari(db, mb);
    const se = Math.sqrt(va / da.length + vb / db.length);
    const t = se > 0 ? (mb - ma) / se : 0;
    const df = se > 0 ? (va / da.length + vb / db.length) ** 2 / ((va / da.length) ** 2 / (da.length - 1) + (vb / db.length) ** 2 / (db.length - 1)) : 1;
    const p = se > 0 ? tTwoSidedP(t, df) : 1;
    const ci = (m: number, v: number, n: number) => [m - 1.96 * Math.sqrt(v / n), m + 1.96 * Math.sqrt(v / n)];
    [a.low, a.high] = ci(ma, va, da.length); [b.low, b.high] = ci(mb, vb, db.length);
    a.value = ma; b.value = mb;
    const lift = ma > 0 ? mb / ma - 1 : null;
    warnings.push({ level: "caution", message: "Sales per 1,000 views is compared day by day, which is less precise than rate metrics." });
    const verdict: Verdict = daysObserved < plan.days ? "too_early" : p < 0.05 ? (mb > ma ? "b_wins" : "a_wins") : "inconclusive";
    if (verdict === "too_early") warnings.push({ level: "caution", message: `Only ${daysObserved} of ${plan.days} planned days so far. No winner is called until the window ends.` });
    return { ...base, unitName: "impressions", successName: "sales", verdict, a, b, relativeLift: lift, liftLow: null, liftHigh: null, pValue: Math.round(p * 10000) / 10000, warnings };
  }

  // ---- Rate metrics ----
  const def = DEFS[plan.metric] ?? DEFS.ctr;
  const unitsOf = (rs: DailyRow[]) =>
    rs.reduce((s, r) => s + (def.unit === "impressions" ? r.impressions : def.unit === "clicks" ? (r.clicks ?? 0) : (r.video_views ?? r.impressions)), 0);
  const succOf = (rs: DailyRow[]) => (rs.every((r) => r[def.success] === null) ? null : rs.reduce((s, r) => s + ((r[def.success] as number | null) ?? 0), 0));
  const a = empty(A), b = empty(B);
  a.units = unitsOf(A.rs); b.units = unitsOf(B.rs);
  a.successes = succOf(A.rs); b.successes = succOf(B.rs);

  if (a.successes === null || b.successes === null) {
    warnings.push({ level: "stop", message: `The upload has no "${def.successName}" column. Map it and upload again.` });
    return { ...base, unitName: def.unitName, successName: def.successName, verdict: "not_enough_data", a, b, relativeLift: null, liftLow: null, liftHigh: null, pValue: null, warnings };
  }
  for (const arm of [a, b]) {
    if (arm.units > 0) {
      arm.value = (arm.successes as number) / arm.units;
      [arm.low, arm.high] = wilson(arm.successes as number, arm.units);
    }
  }
  const xa = a.successes, xb = b.successes;
  if (a.units === 0 || b.units === 0 || xa + xb < 10) {
    warnings.push({ level: "stop", message: `Too few ${def.successName} so far (${xa + xb}). A test needs at least 10 in total to say anything.` });
    return { ...base, unitName: def.unitName, successName: def.successName, verdict: "not_enough_data", a, b, relativeLift: null, liftLow: null, liftHigh: null, pValue: null, warnings };
  }
  const p = twoProportionP(xa, a.units, xb, b.units);
  const rl = relativeLift(xa, a.units, xb, b.units);
  let verdict: Verdict = p < 0.05 ? ((b.value as number) > (a.value as number) ? "b_wins" : "a_wins") : "inconclusive";
  if (daysObserved < plan.days) {
    verdict = "too_early";
    warnings.push({ level: "caution", message: `Only ${daysObserved} of ${plan.days} planned days so far. No winner is called until the window ends, even if one looks ahead.` });
  }
  return {
    ...base, unitName: def.unitName, successName: def.successName, verdict, a, b,
    relativeLift: rl ? rl[0] : null, liftLow: rl ? rl[1] : null, liftHigh: rl ? rl[2] : null,
    pValue: Math.round(p * 10000) / 10000, warnings,
  };
}
