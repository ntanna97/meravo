import assert from "node:assert/strict";
import { draftBrief, draftOutreach, median, scoreCreators, tierOf, toCsv, type Candidate, type CandidateVideo } from "../../lib/creators/match.ts";

const v = (id: string, er: number, o: Partial<CandidateVideo> = {}): CandidateVideo => ({
  id, engagement_rate: er, views: 10000, caption: null, hook_type: "pov", format: "review", demo_style: "none",
  creator_type: "everyday_user", product_category: "moisturizer", ...o,
});
const idea = { hook_type: "problem_callout", format: "tutorial", demo_style: "texture_shot" };

const fit: Candidate = {
  handle: "skinwithsam", name: "Sam", followers: 42_000, verified: false, is_seller: true, bio: null,
  videos: [
    v("f1", 0.09, { format: "tutorial", hook_type: "problem_callout", demo_style: "texture_shot", product_category: "Serum", creator_type: "esthetician" }),
    v("f2", 0.08, { format: "tutorial", demo_style: "texture_shot", product_category: "serum" }),
    v("f3", 0.07, { format: "review" }),
  ],
};
const meh: Candidate = { handle: "random", name: null, followers: 2_000_000, verified: true, is_seller: false, bio: null, videos: [v("m1", 0.02)] };
const brand: Candidate = {
  handle: "bigbrand", name: null, followers: 900_000, verified: true, is_seller: true, bio: null,
  videos: [v("b1", 0.2, { creator_type: "brand_account", format: "tutorial" }), v("b2", 0.2, { creator_type: "brand_account" })],
};

const res = scoreCreators([meh, brand, fit], idea, "Serum", 0.04);
assert.deepEqual(res.map((r) => r.handle), ["skinwithsam", "random"]); // brand accounts left out
const top = res[0];
assert.equal(top.tier, "micro");
assert.ok(top.score > 50 && top.score <= 100, `score ${top.score}`);
assert.equal(Object.values(top.breakdown).reduce((a, b) => a + b, 0), top.score);
assert.ok(top.breakdown.commercial === 10 && top.breakdown.relationship === 5);
assert.ok(top.reasons.some((r) => r.startsWith("2 of 3 videos are Tutorial")));
assert.ok(top.reasons.some((r) => r.includes("2.0× your library")));
assert.ok(top.reasons.some((r) => r === "Posts about serum"));
assert.ok(top.reasons.includes("Already sells on TikTok Shop"));
assert.ok(top.reasons.some((r) => r.includes("esthetician")));
assert.equal(top.evidence_video_ids[0], "f1");
assert.ok(res[1].reasons.some((r) => r.includes("weak signal")));
assert.equal(res[1].tier, "mega");

// Six-part score: real sales, relationship history and do-not-contact.
import { WEIGHTS } from "../../lib/creators/match.ts";
assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
const withSales = scoreCreators([meh, fit], idea, "Serum", 0.04, 25, {
  sales: new Map([["random", { views: 100_000, gmv: 900 }]]), salesMedianPer1k: 3,
  history: new Map([["skinwithsam", "declined"]]),
});
const rnd = withSales.find((r) => r.handle === "random")!;
assert.equal(rnd.breakdown.selling, 25); // $9 per 1k vs $3 typical = 3x
assert.ok(rnd.reasons.some((r) => r.startsWith("Sold $900")));
assert.equal(withSales.find((r) => r.handle === "skinwithsam")!.breakdown.relationship, 1);
assert.deepEqual(scoreCreators([meh, fit], idea, "Serum", 0.04, 25, { excluded: new Set(["skinwithsam"]) }).map((r) => r.handle), ["random"]);

assert.equal(tierOf(null), "unknown");
assert.equal(tierOf(9_999), "nano");
assert.equal(median([3, 1, 2, 10]), 2.5);
assert.equal(median([]), null);

const d = {
  creatorName: "Sam", handle: "skinwithsam", brandName: "Dew Co", productName: "Dew Serum",
  idea: { ...idea, title: "Texture demo", example_hook_line: "Dry by noon?", creative_outline: "Hook. Texture. Apply.", cta: "shop_link" },
  verifiedClaims: ["Hydrates for 24 hours"], banned: ["miracle"], tone: "warm",
};
const msg = draftOutreach(d);
assert.ok(msg.startsWith("Hi Sam!"));
assert.ok(msg.includes("[ADD YOUR OFFER"));
const brief = draftBrief(d);
assert.ok(brief.includes("- Hydrates for 24 hours"));
assert.ok(brief.includes('- "miracle"'));
assert.ok(brief.includes("Shop link / orange cart"));
assert.ok(draftBrief({ ...d, verifiedClaims: [] }).includes("No product claims yet"));

const csv = toCsv([{ handle: "a", note: '=HYPERLINK("x")', msg: "line1\nline2, ok" }]);
assert.equal(csv, 'handle,note,msg\r\na,"\'=HYPERLINK(""x"")","line1\nline2, ok"');

console.log("ALL CREATOR TESTS PASSED");
