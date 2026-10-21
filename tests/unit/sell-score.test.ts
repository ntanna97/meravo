import assert from "node:assert/strict";
import { backtest, brandEvidence, marketEvidence, rankBySell, sellScore } from "../../lib/market/score.ts";
import { marketPatterns, type LabelledVideo } from "../../lib/market/patterns.ts";

const brand = [
  ...brandEvidence("hook_type", [
    { value: "before_after", videos: 30, views: "900000", lift: "0.5" },
    { value: "question", videos: 3, views: 50_000, lift: 2 }, // too few videos: not strong
  ]),
  ...brandEvidence("format", [{ value: "routine", videos: 20, views: 400_000, lift: -0.2 }]),
];
const market = [
  { dimension: "hook_type", value: "question", videos: 10, views: 200_000, lift: 0.3, strong: true, source: "market" as const },
  { dimension: "demo_style", value: "texture_shot", videos: 40, views: 2_000_000, lift: 1, strong: true, source: "market" as const },
];

// One brand label: lift 0.5 shrunk by 30/40 → 0.375
const one = sellScore({ hook_type: "before_after" }, brand, market);
assert.equal(one.multiplier, 1.38);
assert.equal(one.versus, "your average");
assert.equal(one.confidence, "medium", "one label with 30 videos");
assert.equal(one.parts[0].used_lift, 0.375);

// Brand evidence beats market; weak brand evidence falls back to the market.
const q = sellScore({ hook_type: "question" }, brand, market);
assert.equal(q.parts[0].source, "market");
assert.equal(q.versus, "the skincare average");
assert.equal(q.confidence, "low");

// Two labels, mixed sources, damped: exp(0.7 × (ln 1.375 + ln (1 + 1×40/50)))
const two = sellScore({ hook_type: "before_after", demo_style: "texture_shot", format: "skit" }, brand, market);
assert.equal(two.parts.length, 2, "unknown format is skipped");
assert.equal(two.multiplier, Number(Math.exp(0.7 * (Math.log(1.375) + Math.log(1.8))).toFixed(2)));
assert.equal(two.versus, "average");
assert.equal(two.confidence, "high");

// Negative evidence pulls below average; nothing known = no score.
assert.ok(sellScore({ format: "routine" }, brand, market).multiplier! < 1);
const none = sellScore({ hook_type: "pov" }, brand, market);
assert.equal(none.multiplier, null);
assert.equal(none.confidence, "none");

// Back-test: before/after hooks really do sell 3× more in this made-up market, so the score should be right.
const tags = (hook: string) => ({ hook_type: hook, format: "talking_head", demo_style: null, cta: null, creator_type: null, tone: null, claim_types: [], has_discount: null });
const vids: LabelledVideo[] = [];
for (let i = 0; i < 12; i++) vids.push({ video_id: `ba${i}`, units: 30 + (i % 3), views: 10_000, duration_s: 20, author_followers: 1000, tags: tags("before_after") });
for (let i = 0; i < 12; i++) vids.push({ video_id: `q${i}`, units: 10 + (i % 3), views: 10_000, duration_s: 20, author_followers: 1000, tags: tags("question") });
const bt = backtest(vids)!;
assert.equal(bt.checked, 24);
assert.equal(bt.hitRate, 1);
assert.equal(bt.beatPicked, 12);
assert.equal(bt.beatHit, 12);
assert.ok(bt.rankCorr! > 0.5, `rank correlation ${bt.rankCorr}`);
assert.equal(backtest(vids.slice(0, 5)), null, "too few videos to judge");
assert.ok(marketEvidence(marketPatterns(vids).patterns).some((e) => e.strong));
const rows = [
  { id: "pov", views: 9_000_000, hook_type: "pov" },
  { id: "ba", views: 1000, hook_type: "before_after" },
  { id: "q", views: 5000, hook_type: "question" },
  { id: "pov2", views: 10, hook_type: "pov" },
];
assert.deepEqual(rankBySell(rows, (r) => sellScore({ hook_type: r.hook_type }, brand, market)).map((r) => r.id), ["ba", "q", "pov", "pov2"], "scored first, then unscored by views");
console.log("ALL SELL SCORE TESTS PASSED");

// Steering the AI: the best combination uses the strongest labels; weak and negative styles never appear in it.
import { bestStyles, styleBlock } from "../../lib/market/score.ts";
const nm = (_d: string, v: string) => v;
const bs = bestStyles(brand, market, nm);
assert.equal(bs.best[0].idea.hook_type, "before_after");
assert.equal(bs.best[0].idea.demo_style, "texture_shot");
assert.ok(!bs.best.some((c) => c.idea.format === "routine"), "negative styles are not suggested");
assert.ok(bs.best.every((c) => c.score.multiplier! > 1));
assert.deepEqual(bs.avoid.map((e) => e.value), ["routine"]);
const sb = styleBlock(brand, market, nm)!;
assert.ok(sb.startsWith("<style_scores>") && sb.endsWith("</style_scores>"));
assert.ok(sb.includes("1. hook before_after + demo texture_shot"));
assert.ok(sb.includes("- format routine: -20% (20 videos, this brand's sales)"));
assert.equal(styleBlock([], [], nm), null);
console.log("ALL STYLE STEERING TESTS PASSED");
