import assert from "node:assert/strict";
import { isSkincare, lengthBucket, marketBlock, marketLabel, marketPatterns, sizeBucket, type LabelledVideo } from "../../lib/market/patterns.ts";

assert.equal(lengthBucket(9), "under_15s");
assert.equal(lengthBucket(45), "30_60s");
assert.equal(lengthBucket(null), null);
assert.equal(sizeBucket(50_000), "10k_100k");
assert.equal(sizeBucket(2_000_000), "over_1m");
assert.equal(marketLabel("length", "15_30s"), "15–30 seconds");
assert.equal(marketLabel("hook_type", "before_after"), "Before / after");

const tags = (hook: string, claims: string[] = []) => ({ hook_type: hook, format: "talking_head", demo_style: null, cta: "shop_link", creator_type: "everyday_user", tone: null, claim_types: claims, has_discount: false });
const vids: LabelledVideo[] = [
  ...Array.from({ length: 5 }, (_, i) => ({ video_id: `ba${i}`, units: 40, views: 10_000, duration_s: 20, author_followers: 5_000, tags: tags("before_after", ["efficacy", "efficacy"]) })),
  ...Array.from({ length: 5 }, (_, i) => ({ video_id: `q${i}`, units: 10, views: 10_000, duration_s: 70, author_followers: 500_000, tags: tags("question") })),
  { video_id: "pov", units: 100, views: 1_000, duration_s: 10, author_followers: null, tags: tags("pov") },
  { video_id: "nolabel", units: 5, views: 5_000, duration_s: null, author_followers: null, tags: null },
  { video_id: "noviews", units: 99, views: 0, duration_s: 10, author_followers: null, tags: tags("pov") },
];
const m = marketPatterns(vids);
assert.equal(m.videos, 12, "videos without views are left out");
assert.equal(m.labelled, 11);
// overall = (200 + 50 + 100 + 5) / (50k + 50k + 1k + 5k) × 1000
assert.equal(m.overallPer1k, 3.35);
const hooks = m.patterns.filter((p) => p.dimension === "hook_type");
assert.equal(hooks[0].value, "before_after", "solid patterns come before early signals");
assert.equal(hooks[0].per1k, 4);
assert.equal(hooks[0].solid, true);
assert.equal(hooks.find((h) => h.value === "pov")!.solid, false, "one video is an early signal");
assert.equal(m.patterns.find((p) => p.dimension === "claim_types" && p.value === "efficacy")!.videos, 5, "a claim type counts once per video");
assert.equal(m.patterns.find((p) => p.dimension === "length" && p.value === "over_60s")!.per1k, 1);
assert.equal(m.patterns.find((p) => p.dimension === "creator_size" && p.value === "under_10k")!.lift, 0.19);

const block = marketBlock(m)!;
assert.ok(block.startsWith("<market_patterns>") && block.includes("not this brand's sales"));
assert.ok(block.includes("Hook = Before / after | 5 videos, 50,000 views | 4 units per 1k views | +19%"));
assert.ok(!block.includes("POV"), "early signals stay out of briefs");
assert.equal(marketBlock(marketPatterns([])), null);

assert.equal(isSkincare("Serum", null), true);
assert.equal(isSkincare(null, "Daily SPF 50 sunscreen"), true);
assert.equal(isSkincare("Hair oil", "Growth oil"), false);
console.log("ALL MARKET PATTERN TESTS PASSED");
