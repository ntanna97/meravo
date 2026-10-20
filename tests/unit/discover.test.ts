import assert from "node:assert/strict";
import { cleanKeyword, feedCostEstimate, feedPlan, isoWeek, mapAd, parseTags, pickTrending, rankVideos, suggestTags, toTag, topAdsInput } from "../../lib/discover/discover.ts";

assert.equal(toTag("#Skin Care"), "skincare");
assert.equal(toTag("lip-oil"), "lipoil");
assert.equal(toTag("#"), null);
assert.deepEqual(parseTags("#skincare, SkinCare\n#lip oil, x"), ["skincare", "lipoil"]);
assert.equal(parseTags("one,two,three,four,five,six").length, 5);
assert.deepEqual(suggestTags(["Skin care", "Skin care", null, "Lip Oil"]), ["skincare", "lipoil"]);
assert.deepEqual(suggestTags([]), ["beauty", "skincare", "makeup"]);
assert.equal(cleanKeyword("  skin   care "), "skin care");
assert.equal(cleanKeyword("<script>"), null);
assert.equal((topAdsInput("US", null) as Record<string, unknown>).keyword, undefined);
assert.equal((topAdsInput("US", "skincare") as Record<string, unknown>).keyword, "skincare");

assert.deepEqual(pickTrending([
  { rank: 3, name: "GlowUp" }, { rank: 1, name: "halloween", promoted: true }, { rank: 2, hashtag: "fallvibes" }, { rank: 4, name: "glowup" }, { rank: 5, name: "!!" },
]), ["fallvibes", "glowup"]);

const ad = mapAd({ adId: "7400000000000000001", brandName: "Dew Co", ctr: 0.82, costTier: 3, likes: 12000, videoUrl: "https://v16.tiktokcdn.com/x.mp4",
  detailsUrl: "https://ads.tiktok.com/business/creativecenter/topads/7400000000000000001/", landingPage: "javascript:alert(1)", countryCodes: ["US", "bad"] })!;
assert.equal(ad.external_id, "7400000000000000001");
assert.equal(ad.ctr_score, 0.82);
assert.equal(ad.landing_page, null);
assert.deepEqual(ad.country_codes, ["US"]);
assert.ok(ad.details_url?.startsWith("https://ads.tiktok.com/"));
const snake = mapAd({ ad_id: "7400000000000000002", video_url_720p: "https://x/y.mp4", cost_score: 9, ctr: 3 })!;
assert.equal(snake.video_url, "https://x/y.mp4");
assert.equal(snake.cost_tier, null);
assert.equal(snake.ctr_score, null);
assert.equal(mapAd({ adId: "abc" }), null);
assert.equal(mapAd({ error: "blocked", adId: "7400000000000000003" }), null);

const plan = feedPlan({ category_tags: [], ad_keyword: null }, ["skincare"], ["fallvibes", "tiktokshop"]);
assert.deepEqual(plan.map((p) => p.purpose), ["feed_category", "feed_trending", "feed_ads_category", "feed_ads_all"]);
assert.deepEqual(plan[0].terms, ["skincare"]);
assert.deepEqual(plan[1].terms, ["fallvibes", "tiktokshop", "tiktokmademebuyit"]);
assert.deepEqual(plan[2].terms, ["skincare"]);
assert.ok(feedCostEstimate(plan, 0.0017) < 1, "a weekly refresh should cost well under $1");

assert.equal(isoWeek(new Date("2026-10-19T12:00:00Z")), "2026-W43");
assert.equal(isoWeek(new Date("2027-01-01T12:00:00Z")), "2026-W53");
assert.deepEqual(rankVideos([{ views: 10, engagement_rate: 0.1 }, { views: 20, engagement_rate: 0 }, { views: 10, engagement_rate: 0.2 }]).map((r) => r.engagement_rate), [0, 0.2, 0.1]);
console.log("ALL DISCOVER TESTS PASSED");
