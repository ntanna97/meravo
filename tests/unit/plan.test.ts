import assert from "node:assert/strict";
import {
  buildVariants,
  decisionRule,
  experimentCode,
  minimumDetectableLift,
  planFeasibility,
  setupSteps,
  unitsNeeded,
} from "../../lib/experiments/plan.ts";

// Textbook check: 1% baseline, 20% relative lift -> about 38,850 per arm (alpha .05, power .8).
const need = unitsNeeded(0.01, 0.2);
assert.ok(need > 38_500 && need < 39_200, `units needed ${need}`);
assert.ok(Math.abs(minimumDetectableLift(0.01, need) - 0.2) < 0.002);
assert.equal(minimumDetectableLift(0.01, 0), Infinity);

// CTR test: $50/day per version, 10 days, CPM $8 -> 62,500 impressions per version.
let f = planFeasibility({ metric: "ctr", baselineRate: 0.01, dailyBudgetPerVariantUsd: 50, days: 10 });
assert.equal(f.impressionsPerVariant, 62_500);
assert.equal(f.unitName, "impressions");
assert.equal(f.totalSpendUsd, 1000);
assert.equal(f.baselineSource, "brand");
assert.equal(f.verdict, "good", JSON.stringify(f));

// Small budget -> too small, with a concrete suggestion and a stop for the TikTok minimum.
f = planFeasibility({ metric: "ctr", baselineRate: 0.01, dailyBudgetPerVariantUsd: 10, days: 5 });
assert.equal(f.verdict, "too_small");
assert.ok(f.warnings.some((w) => w.level === "stop" && w.message.includes("$20")));
assert.ok(f.warnings.some((w) => w.message.includes("days at this budget")));
assert.ok(f.daysNeededForTarget > 5);

// Click-based metric uses clicks, and a missing baseline uses the benchmark.
f = planFeasibility({ metric: "conversion_rate", baselineRate: null, dailyBudgetPerVariantUsd: 100, days: 14 });
assert.equal(f.unitName, "clicks");
assert.equal(f.unitsPerVariant, Math.floor(175_000 * 0.01));
assert.equal(f.baselineSource, "benchmark");
assert.equal(f.verdict, "too_small"); // conversion tests need a lot of clicks

// Money metric is planned as conversion rate, with a caution.
f = planFeasibility({ metric: "gmv_per_1k_views", baselineRate: 0.03, dailyBudgetPerVariantUsd: 50, days: 7 });
assert.equal(f.metricPlannedAs, "conversion_rate");
assert.ok(f.warnings.some((w) => w.message.includes("Sales per 1,000 views")));

// Too short / out-of-range baseline.
f = planFeasibility({ metric: "hook_rate", baselineRate: 1.5, dailyBudgetPerVariantUsd: 30, days: 2 });
assert.equal(f.baselineSource, "benchmark");
assert.ok(f.warnings.some((w) => w.level === "stop" && w.message.includes("3 days")));

// Manifest pieces.
const idea = {
  id: "x", title: "Texture demo", hypothesis: "B beats A", control: "Talking-head review",
  hook_type: "problem_callout", format: "tutorial", demo_style: "texture_shot", cta: "shop_link",
  example_hook_line: "Dry by noon?", creative_outline: "Hook. Texture. Apply.", primary_metric: "ctr" as const,
};
const v = buildVariants(idea, "Dew Serum", (_d, x) => x ?? "–");
assert.deepEqual(v.map((x) => x.key), ["A", "B"]);
assert.ok(v[0].brief.some((b) => b.includes("Talking-head review")));
assert.ok(v[1].brief.some((b) => b.includes("Dry by noon?")));
assert.ok(decisionRule("ctr", 10).includes("inconclusive"));
assert.equal(experimentCode("ab12cd34-0000-4000-a000-000000000000"), "MRV-AB12CD");
const steps = setupSteps({ code: "MRV-AB12CD", metric: "ctr", dailyUsd: 50, days: 10, startDate: "2026-11-02", productName: "Dew Serum" });
assert.ok(steps.some((s) => s.includes('"Traffic"')));
assert.ok(steps.some((s) => s.includes("MRV-AB12CD-B")));

console.log("ALL PLAN TESTS PASSED");
