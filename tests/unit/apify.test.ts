import assert from "node:assert/strict";
import { buildActorInput, estimateCostUsd, mapApifyItem, parseTerms, topComments, vttToText } from "../../lib/content/apify.ts";

assert.deepEqual(parseTerms("#Niacinamide, barrier cream\n#niacinamide", "hashtag"), ["niacinamide", "barriercream"]);
assert.deepEqual(parseTerms("  barrier   cream , serum ", "keyword"), ["barrier cream", "serum"]);
assert.equal(estimateCostUsd({ terms: ["a", "b"], per_term: 100, depth: "standard" }), 0.34);

const hi = buildActorInput({ query_type: "hashtag", terms: ["x"], per_term: 50, sort: "most_liked", date_range: "month", depth: "standard" });
assert.deepEqual(hi.hashtags, ["x"]);
assert.equal(hi.shouldDownloadVideos, false);
assert.equal(hi.videoSearchSorting, undefined); // sorting only applies to keyword search
const ki = buildActorInput({ query_type: "keyword", terms: ["x"], per_term: 50, sort: "most_liked", date_range: "month", depth: "deep" });
assert.equal(ki.videoSearchSorting, "MOST_LIKED");
assert.equal(ki.videoSearchDateFilter, "PAST_MONTH");
assert.equal(ki.commentsPerPost, 20);

const row = mapApifyItem({
  id: "7300", text: "POV: my skin barrier is back 😭 #skincare #BarrierRepair", textLanguage: "en",
  createTime: 1700000000, isAd: false, hasTikTokShopProduct: true, webVideoUrl: "https://www.tiktok.com/@a/video/7300",
  diggCount: 900, commentCount: 50, shareCount: 30, collectCount: 20, playCount: 10000,
  hashtags: [{ name: "skincare" }, { name: "BarrierRepair" }],
  authorMeta: { name: "glowwithme", nickName: "Glow", verified: false, fans: 12000, heart: 300000, video: 85, commerceUserInfo: { commerceUser: true } },
  musicMeta: { musicName: "original sound", musicOriginal: true },
  videoMeta: { duration: 23, subtitleLinks: [{ language: "spa-ES", downloadLink: "https://s/es" }, { language: "eng-US", downloadLink: "https://s/en" }] },
  searchQuery: "barrier cream",
});
assert.ok(row);
assert.equal(row!.views, 10000);
assert.equal(row!.saves, 20);
assert.deepEqual(row!.hashtags, ["skincare", "barrierrepair"]);
assert.equal(row!.author_is_seller, true);
assert.equal(row!.subtitle_url, "https://s/en");
assert.equal(row!.posted_at, new Date(1700000000 * 1000).toISOString());
assert.equal(row!.matched_term, "barrier cream");
assert.equal(mapApifyItem({ url: "x", error: "blocked", errorCode: "X" }), null);

assert.equal(
  vttToText("WEBVTT\n\n1\n00:00:00.000 --> 00:00:01.500\nOkay so <b>this</b> serum\n\n2\n00:00:01.500 --> 00:00:03.000\nOkay so this serum\nchanged my skin"),
  "Okay so this serum changed my skin",
);
assert.deepEqual(topComments([{ text: "link?", diggCount: 5, uniqueId: "someone" }, { text: "does it pill", diggCount: 40 }], 1), [{ text: "does it pill", likes: 40 }]);
console.log("ALL APIFY TESTS PASSED");

// Competitor accounts (profile collections).
import { parseHandle } from "../../lib/content/apify.ts";
assert.equal(parseHandle("@Glow.Recipe"), "glow.recipe");
assert.equal(parseHandle("https://www.tiktok.com/@summerfridays?lang=en"), "summerfridays");
assert.equal(parseHandle("not a handle!"), null);
assert.deepEqual(parseTerms("@a.b, @a.b\nbad handle!, cd_e", "profile"), ["a.b", "cd_e"]);
const pi = buildActorInput({ query_type: "profile", terms: ["glowrecipe"], per_term: 30, sort: "most_liked", date_range: "all", depth: "standard" });
assert.deepEqual(pi.profiles, ["glowrecipe"]);
assert.equal(pi.profileSorting, "popular");
assert.equal(pi.shouldDownloadVideos, false, "collections never download video files");
console.log("ALL PROFILE TESTS PASSED");
