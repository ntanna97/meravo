import assert from "node:assert/strict";
import {
  guessResultColumns, normalizeResults, parseDay, parseNumber, validateDailyRows, variantOf, type DailyRow,
} from "../../lib/experiments/results.ts";
import { analyzeTest, normalCdf, relativeLift, tTwoSidedP, twoProportionP, wilson } from "../../lib/experiments/analyze.ts";

// ---- Reading the file -------------------------------------------------------------------
assert.equal(parseNumber("$1,234.50"), 1234.5);
assert.equal(parseNumber("-"), null);
assert.ok(Number.isNaN(parseNumber("abc") as number));
assert.equal(parseDay("2026-11-02 00:00:00"), "2026-11-02");
assert.equal(parseDay("11/02/2026"), "2026-11-02");
assert.equal(parseDay("2026-02-30"), null);
assert.equal(variantOf("MRV-AB12CD-B Dew serum", "MRV-AB12CD"), "B");
assert.equal(variantOf("mrv-ab12cd_a", "MRV-AB12CD"), "A");
assert.equal(variantOf("MRV-ZZZZZZ-A", "MRV-AB12CD"), null);
assert.equal(variantOf("MRV-AB12CD-BIG", "MRV-AB12CD"), null);

const headers = ["Ad group name", "By Day", "Cost", "Impressions", "Clicks (destination)", "2-second video views", "Purchases", "Gross revenue", "CPC"];
const map = guessResultColumns(headers);
assert.equal(map.ad_group, "Ad group name");
assert.equal(map.day, "By Day");
assert.equal(map.spend, "Cost");
assert.equal(map.clicks, "Clicks (destination)");
assert.equal(map.hook_views, "2-second video views");
assert.equal(map.conversions, "Purchases");
assert.equal(map.gmv, "Gross revenue");

const rec = (g: string, d: string, cost: string, imp: string, clicks: string) => ({
  "Ad group name": g, "By Day": d, Cost: cost, Impressions: imp, "Clicks (destination)": clicks,
  "2-second video views": "", Purchases: "1", "Gross revenue": "$28.00", CPC: "0.5",
});
const n = normalizeResults(
  [
    rec("MRV-AB12CD-A", "2026-11-02", "$50.00", "6,000", "60"),
    rec("MRV-AB12CD-A", "2026-11-02", "1.00", "100", "1"), // duplicate day: summed
    rec("MRV-AB12CD-B", "2026-11-02", "50", "6100", "75"),
    rec("Some other ad group", "2026-11-02", "10", "100", "1"),
    rec("MRV-AB12CD-B", "not a date", "50", "6100", "75"),
    rec("Total", "", "161", "18300", "212"),
  ],
  map,
  "MRV-AB12CD",
);
assert.equal(n.rows.length, 2);
assert.deepEqual(n.rows.map((r) => [r.variant, r.spend, r.impressions, r.clicks]), [["A", 51, 6100, 61], ["B", 50, 6100, 75]]);
assert.equal(n.rows[0].hook_views, null);
assert.equal(n.rows[0].gmv, 56);
assert.deepEqual(n.unmatchedAdGroups, ["Some other ad group"]);
assert.equal(n.skipped.length, 1);
assert.equal(validateDailyRows(n.rows).length, 2);
assert.equal(validateDailyRows([{ ...n.rows[0], spend: -1 }, { ...n.rows[0], day: "2026-13-01" }, "x"]).length, 0);

// ---- Statistics against textbook values -------------------------------------------------
assert.ok(Math.abs(normalCdf(1.959964) - 0.975) < 1e-6);
assert.ok(Math.abs(tTwoSidedP(2.228, 10) - 0.05) < 0.001);
assert.ok(Math.abs(tTwoSidedP(2.0, 1000) - 0.0458) < 0.001);
const p = twoProportionP(100, 10000, 130, 10000);
assert.ok(p > 0.045 && p < 0.048, `p ${p}`);
const [lo, hi] = wilson(10, 100);
assert.ok(Math.abs(lo - 0.0552) < 0.001 && Math.abs(hi - 0.1744) < 0.001);
const rl = relativeLift(100, 10000, 130, 10000)!;
assert.ok(Math.abs(rl[0] - 0.3) < 1e-9 && rl[1] > 0 && rl[2] > 0.6);

// ---- Verdicts ----------------------------------------------------------------------------
const days = (start: string, n: number) => Array.from({ length: n }, (_, i) => {
  const d = new Date(`${start}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10);
});
const mk = (v: "A" | "B", day: string, imp: number, clicks: number): DailyRow => ({
  variant: v, day, spend: 50, impressions: imp, clicks, video_views: null, hook_views: null, engagements: null,
  add_to_carts: null, conversions: null, gmv: null,
});
const full = days("2026-11-02", 10).flatMap((d) => [mk("A", d, 6000, 60), mk("B", d, 6000, 84)]);
const plan = { metric: "ctr", days: 10, startDate: "2026-11-02", maxSpendUsd: 1000 };
let r = analyzeTest(full, plan);
assert.equal(r.verdict, "b_wins", JSON.stringify(r));
assert.ok(r.relativeLift! > 0.39 && r.relativeLift! < 0.41);
assert.equal(r.totalSpend, 1000);

// Same data, only 5 of 10 days: never call it early.
r = analyzeTest(full.filter((x) => x.day < "2026-11-07"), plan);
assert.equal(r.verdict, "too_early");

// Tiny real difference -> inconclusive, not a winner.
r = analyzeTest(days("2026-11-02", 10).flatMap((d) => [mk("A", d, 6000, 60), mk("B", d, 6000, 62)]), plan);
assert.equal(r.verdict, "inconclusive");

// Extra days after the window are excluded; over-budget and uneven delivery are flagged.
r = analyzeTest([...full, mk("A", "2026-11-20", 6000, 0), mk("B", "2026-11-20", 6000, 999)], { ...plan, maxSpendUsd: 500 });
assert.equal(r.verdict, "b_wins");
assert.ok(r.warnings.some((w) => w.message.includes("outside the planned")));
assert.ok(r.warnings.some((w) => w.message.includes("over the approved")));
r = analyzeTest(days("2026-11-02", 10).flatMap((d) => [mk("A", d, 9000, 90), mk("B", d, 3000, 40)]), plan);
assert.ok(r.warnings.some((w) => w.message.includes("Delivery was uneven")));

// Missing success column -> not enough data.
r = analyzeTest(full, { ...plan, metric: "conversion_rate" });
assert.equal(r.verdict, "not_enough_data");

// Sales per 1,000 views: day-level comparison.
const g = (v: "A" | "B", d: string, gmv: number): DailyRow => ({ ...mk(v, d, 10000, 100), gmv });
r = analyzeTest(days("2026-11-02", 7).flatMap((d, i) => [g("A", d, 100 + (i % 3) * 5), g("B", d, 160 + (i % 3) * 5)]), { ...plan, metric: "gmv_per_1k_views", days: 7 });
assert.equal(r.verdict, "b_wins");
assert.ok(Math.abs((r.a.value as number) - 10.5) < 0.5);

console.log("ALL RESULTS TESTS PASSED");
