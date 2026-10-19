// Test planner maths (PRD F5 MVP). Pure code, no AI, no network.
// A two-version (A/B) creative test: A = control, B = the approved idea.
// Feasibility uses the standard two-proportion sample-size formula
// (two-sided alpha 0.05, power 0.8), which is a planning estimate, not a guarantee.

export const METRICS = {
  engagement_rate: { label: "Engagement rate", per: "view", benchmark: 0.06, note: "likes + comments + shares + saves ÷ views" },
  hook_rate: { label: "Hook rate", per: "impression", benchmark: 0.25, note: "3-second views ÷ impressions" },
  ctr: { label: "Click-through rate", per: "impression", benchmark: 0.01, note: "clicks ÷ impressions" },
  add_to_cart_rate: { label: "Add-to-cart rate", per: "click", benchmark: 0.08, note: "add-to-carts ÷ clicks" },
  conversion_rate: { label: "Conversion rate", per: "click", benchmark: 0.03, note: "orders ÷ clicks" },
  gmv_per_1k_views: { label: "Sales per 1,000 views", per: "impression", benchmark: null, note: "planned using conversion rate" },
} as const;
export type MetricKey = keyof typeof METRICS;

// Rough planning defaults. Brands should replace them with their own numbers when they have them.
export const DEFAULTS = {
  cpm_usd: 8, // cost per 1,000 impressions
  ctr_for_clicks: 0.01, // used to turn impressions into clicks for click-based metrics
  target_lift: 0.2, // the smallest improvement worth detecting: 20% relative
  min_daily_per_variant_usd: 20, // a common TikTok ad group daily minimum
  alpha: 0.05,
  power: 0.8,
};
const Z = 1.959964 + 0.841621; // z for two-sided 5% + z for 80% power

export type PlanInput = {
  metric: MetricKey;
  baselineRate: number | null; // e.g. 0.012 for 1.2%; null = use benchmark
  dailyBudgetPerVariantUsd: number;
  days: number;
  cpmUsd?: number;
  ctrForClicks?: number;
  targetLift?: number;
};

export type Warning = { level: "stop" | "caution"; message: string };

export type Feasibility = {
  metricPlannedAs: MetricKey;
  baselineRate: number;
  baselineSource: "brand" | "benchmark";
  impressionsPerVariant: number;
  unitsPerVariant: number; // views/impressions or clicks, depending on the metric
  unitName: string;
  totalSpendUsd: number;
  mde: number; // smallest relative lift this test can reliably detect (e.g. 0.35 = 35%)
  unitsNeededForTarget: number;
  daysNeededForTarget: number;
  dailyBudgetNeededForTarget: number;
  verdict: "good" | "borderline" | "too_small";
  warnings: Warning[];
};

const round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;

/** Smallest relative lift detectable with n units per arm at baseline p. */
export function minimumDetectableLift(p: number, n: number): number {
  if (n <= 0 || p <= 0 || p >= 1) return Infinity;
  return (Z * Math.sqrt((2 * p * (1 - p)) / n)) / p;
}

/** Units per arm needed to detect a relative lift at baseline p. */
export function unitsNeeded(p: number, lift: number): number {
  if (p <= 0 || p >= 1 || lift <= 0) return Infinity;
  return Math.ceil((Z * Z * 2 * p * (1 - p)) / (p * lift) ** 2);
}

export function planFeasibility(i: PlanInput): Feasibility {
  const warnings: Warning[] = [];
  const cpm = i.cpmUsd && i.cpmUsd > 0 ? i.cpmUsd : DEFAULTS.cpm_usd;
  const ctr = i.ctrForClicks && i.ctrForClicks > 0 && i.ctrForClicks < 1 ? i.ctrForClicks : DEFAULTS.ctr_for_clicks;
  const target = i.targetLift && i.targetLift > 0 ? i.targetLift : DEFAULTS.target_lift;

  // Sales per 1,000 views is a money metric; plan its sample size with conversion rate instead.
  const metricPlannedAs: MetricKey = i.metric === "gmv_per_1k_views" ? "conversion_rate" : i.metric;
  if (i.metric === "gmv_per_1k_views")
    warnings.push({ level: "caution", message: "Sales per 1,000 views is planned using conversion rate. Money metrics vary a lot, so treat this as a rough guide." });
  const m = METRICS[metricPlannedAs];

  const brandRate = i.baselineRate !== null && i.baselineRate > 0 && i.baselineRate < 1 ? i.baselineRate : null;
  const p = brandRate ?? (m.benchmark as number);
  const baselineSource = brandRate ? "brand" : "benchmark";
  if (!brandRate)
    warnings.push({ level: "caution", message: `Using a typical beauty benchmark of ${round(p * 100, 1)}% for ${m.label.toLowerCase()}. Your own number makes this plan much more accurate.` });

  const days = Math.max(0, Math.floor(i.days));
  const daily = Math.max(0, i.dailyBudgetPerVariantUsd);
  const impressions = Math.floor(((daily * days) / cpm) * 1000);
  const perClick = m.per === "click";
  const units = perClick ? Math.floor(impressions * ctr) : impressions;
  const mde = minimumDetectableLift(p, units);
  const need = unitsNeeded(p, target);
  const unitsPerDayPerUsd = ((1 / cpm) * 1000 * (perClick ? ctr : 1));
  const daysNeeded = daily > 0 ? Math.ceil(need / (daily * unitsPerDayPerUsd)) : Infinity;
  const dailyNeeded = days > 0 ? Math.ceil(need / (days * unitsPerDayPerUsd)) : Infinity;

  if (daily < DEFAULTS.min_daily_per_variant_usd)
    warnings.push({ level: "stop", message: `TikTok usually needs at least $${DEFAULTS.min_daily_per_variant_usd} a day per ad group. Raise the daily budget per version.` });
  if (days < 3) warnings.push({ level: "stop", message: "Run for at least 3 days. TikTok's delivery needs time to settle." });
  else if (days < 7) warnings.push({ level: "caution", message: "Under 7 days can mislead, because weekdays and weekends behave differently." });
  if (days > 30) warnings.push({ level: "caution", message: "Over 30 days, creative fatigue and seasonality can blur the result." });

  const verdict: Feasibility["verdict"] = mde <= target * 1.0001 ? "good" : mde <= target * 1.75 ? "borderline" : "too_small";
  if (verdict !== "good" && Number.isFinite(daysNeeded) && Number.isFinite(dailyNeeded))
    warnings.push({
      level: verdict === "too_small" ? "stop" : "caution",
      message: `To reliably spot a ${round(target * 100)}% improvement, run about ${daysNeeded} days at this budget, or about $${dailyNeeded} a day per version for ${days} days.`,
    });

  return {
    metricPlannedAs,
    baselineRate: p,
    baselineSource,
    impressionsPerVariant: impressions,
    unitsPerVariant: units,
    unitName: perClick ? "clicks" : m.per === "view" ? "views" : "impressions",
    totalSpendUsd: round(daily * days * 2, 2),
    mde: Number.isFinite(mde) ? round(mde, 4) : 99,
    unitsNeededForTarget: Number.isFinite(need) ? need : 0,
    daysNeededForTarget: Number.isFinite(daysNeeded) ? daysNeeded : 0,
    dailyBudgetNeededForTarget: Number.isFinite(dailyNeeded) ? dailyNeeded : 0,
    verdict,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// The manifest: what gets frozen on approval.
// ---------------------------------------------------------------------------
export type IdeaForPlan = {
  id: string; title: string; hypothesis: string; control: string | null;
  hook_type: string | null; format: string | null; demo_style: string | null; cta: string | null;
  example_hook_line: string | null; creative_outline: string | null; primary_metric: MetricKey;
};
export type Variant = { key: "A" | "B"; role: "control" | "treatment"; name: string; brief: string[] };

type Labeler = (dim: "hook_type" | "format" | "demo_style" | "cta", v: string | null) => string;

export function buildVariants(idea: IdeaForPlan, productName: string, label: Labeler): Variant[] {
  return [
    {
      key: "A",
      role: "control",
      name: "A: control (your usual style)",
      brief: [
        `Product: ${productName}.`,
        `Make it the way you normally would: ${idea.control ?? "your current best-performing style"}.`,
        "Keep length, music volume, product shots and call to action as close to version B as possible, so the only real difference is the creative idea.",
        "Only say claims that are verified on the Meravo fact sheet.",
      ],
    },
    {
      key: "B",
      role: "treatment",
      name: `B: ${idea.title}`,
      brief: [
        `Product: ${productName}.`,
        `Hook: ${label("hook_type", idea.hook_type)}.${idea.example_hook_line ? ` Example opening: "${idea.example_hook_line}"` : ""}`,
        `Format: ${label("format", idea.format)}. Demo: ${label("demo_style", idea.demo_style)}. Call to action: ${label("cta", idea.cta)}.`,
        ...(idea.creative_outline ? [`Outline: ${idea.creative_outline}`] : []),
        "Keep length, music volume and call to action as close to version A as possible.",
        "Only say claims that are verified on the Meravo fact sheet.",
      ],
    },
  ];
}

export function decisionRule(metric: MetricKey, days: number): string {
  const m = METRICS[metric];
  return `After all ${days} days, compare ${m.label.toLowerCase()} (${m.note}) between A and B. B wins only if it is higher with a two-sided p-value below 0.05. A wins only if it is higher by the same test. Otherwise the result is "inconclusive", and nobody is declared the winner. No stopping early because one version looks ahead.`;
}

export function experimentCode(id: string): string {
  return `MRV-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

const OBJECTIVE: Record<MetricKey, string> = {
  engagement_rate: "Community interaction (or Video views)",
  hook_rate: "Video views",
  ctr: "Traffic",
  add_to_cart_rate: "Product sales (TikTok Shop)",
  conversion_rate: "Product sales (TikTok Shop)",
  gmv_per_1k_views: "Product sales (TikTok Shop)",
};

export function setupSteps(p: { code: string; metric: MetricKey; dailyUsd: number; days: number; startDate: string | null; productName: string }): string[] {
  const start = p.startDate ?? "your chosen start date";
  return [
    "Open TikTok Ads Manager and click Create.",
    `Choose the objective "${OBJECTIVE[p.metric]}". Name the campaign ${p.code} ${p.productName}.`,
    'If your account shows "Split test" (A/B test), turn it on and pick Creative as the thing being tested. If not, make two ad groups that are identical in every setting.',
    `Ad group 1: name it ${p.code}-A. Ad group 2: name it ${p.code}-B. Use the exact same audience, placements, bid strategy and optimisation goal in both.`,
    `Set the budget to $${p.dailyUsd} per day for each ad group, a schedule starting ${start} for ${p.days} days, and no end-date extensions.`,
    `Upload video A only to ${p.code}-A and video B only to ${p.code}-B. Use the same ad text and call-to-action button on both.`,
    "Turn off automatic creative optimisation, Smart Creative and similar \"let TikTok mix things\" options. They would blur the test.",
    "Don't edit either ad group while the test runs. Edits restart TikTok's learning and can break the comparison.",
    `When it ends, export the ad group report (by day, for both ad groups) and upload it to Meravo under test ${p.code}.`,
  ];
}

/** Badge text + style for each test status (used by the Tests pages). */
export const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  draft: { text: "Draft", cls: "bg-current/10" },
  approved: { text: "Approved · locked", cls: "bg-emerald-600 text-white" },
  running: { text: "Running", cls: "bg-sky-600 text-white" },
  completed: { text: "Completed", cls: "bg-current/80 text-background" },
  cancelled: { text: "Cancelled", cls: "bg-current/10 line-through" },
};
