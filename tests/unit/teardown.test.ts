import assert from "node:assert/strict";
import { cleanTeardown, formatValue, frameTimes, TeardownSchema, THEMES, themeOf, type Teardown } from "../../lib/teardown/schema.ts";
import { chooseBasis, cohorts, compare, findingsBlock, headlineFindings, libraryAsVideos, pickVideos, tiktokUrl, type TeardownForCompare, type VideoSales } from "../../lib/teardown/compare.ts";
import { toGeminiSchema } from "../../lib/ai/gemini-schema.ts";
import { costUsd } from "../../lib/ai/pricing.ts";

// ---- A mocked Gemini answer (no network, no spend) -------------------------------------------
const emptyTheme = (key: string) => {
  const t = THEMES.find((x) => x.key === key)!;
  return Object.fromEntries([...t.attrs.map((a) => [a.key, a.kind === "enums" ? [] : null]), ["evidence", []]]);
};
const answer = {
  duration_s: 24.0,
  language: "en",
  transcript: "Dry by noon? Watch this. One pump, press it in.",
  beats: [
    { start: 0, end: 1.2, visual: "Close-up of a tight cheek", spoken: "Dry by noon?", on_screen_text: "Dry by noon?", sound: "Upbeat track", key_frame: true },
    { start: 1.2, end: 6, visual: "Serum bottle enters, one pump", spoken: "Watch this.", on_screen_text: null, sound: null, key_frame: true },
    { start: 20, end: 30, visual: "Points at orange cart", spoken: "Tap the cart", on_screen_text: "Shop now", sound: null, key_frame: true },
  ],
  hook: {
    ...emptyTheme("hook"),
    product_first_s: 1.4, text_by_2s: true, face_first_frame: false, opener: "problem", first_line: "Dry by noon?",
    brand_first_s: 99, // later than the video: must be dropped
    motion_first_second: true, // no evidence: must be dropped
    evidence: [
      { point: "product_first_s", at: 1.4, what: "Bottle enters the frame" },
      { point: "text_by_2s", at: 0.3, what: "Text 'Dry by noon?'" },
      { point: "face_first_frame", at: 0, what: "First frame is a cheek close-up, no face" },
      { point: "opener", at: 0.2, what: "Calls out dryness" },
      { point: "first_line", at: 0.2, what: "Says 'Dry by noon?'" },
      { point: "brand_first_s", at: 99, what: "Logo" },
    ],
  },
  structure: { ...emptyTheme("structure"), cta: "orange_cart", cta_s: 20.5, evidence: [{ point: "cta", at: 20.5, what: "Taps the orange cart" }, { point: "cta_s", at: 20.5, what: "CTA" }] },
  stimulation: { ...emptyTheme("stimulation"), cuts_per_10s: 4, transitions: ["jump_cut"], evidence: [{ point: "cuts_per_10s", at: 3, what: "Cut" }, { point: "transitions", at: 3, what: "Jump cut" }] },
  sound: { ...emptyTheme("sound"), audio: "talking_to_camera", evidence: [{ point: "audio", at: 0.2, what: "Speaks to camera" }] },
  tiktok_first: { ...emptyTheme("tiktok_first"), feel: "native", evidence: [{ point: "feel", at: 0, what: "Selfie, native captions" }] },
  production: { ...emptyTheme("production"), polish: "lo_fi", people: 1, evidence: [{ point: "polish", at: 0, what: "Phone video" }] },
  summary: "Problem hook at 0.2s and product by 1.4s.",
  copy_this: ["Show the bottle by 1.5s"],
};
const parsed = TeardownSchema.parse(answer);

// ---- Safety check ------------------------------------------------------------------------------
const { teardown: t, dropped } = cleanTeardown(parsed);
const hook = t.hook as Record<string, unknown>;
assert.equal(hook.product_first_s, 1.4);
assert.equal(hook.face_first_frame, false, "a proven 'No' stays");
assert.equal(hook.motion_first_second, null, "unproven point dropped");
assert.equal(hook.brand_first_s, null, "a moment past the end is dropped");
assert.ok(dropped.includes("hook.motion_first_second") && dropped.includes("hook.brand_first_s"));
assert.ok(!(t.hook as { evidence: { point: string }[] }).evidence.some((e) => e.point === "brand_first_s"), "evidence for a dropped point is removed");
assert.equal(t.beats[2].end, 24, "beats are clamped to the video length");

// ---- Frames: first frame, product, key frames and CTA; at least 0.8s apart; never past the end.
const times = frameTimes(t);
assert.equal(times[0], 0.1);
assert.ok(times.includes(1.4));
assert.ok(times.every((x, i) => i === 0 || x - times[i - 1] >= 0.8));
assert.ok(times.every((x) => x < 24));
assert.ok(frameTimes(t, 3).length === 3);

// ---- Display ------------------------------------------------------------------------------------
const hookTheme = themeOf("hook");
assert.equal(formatValue(hookTheme.attrs.find((a) => a.key === "product_first_s")!, 1.4), "1.4s");
assert.equal(formatValue(hookTheme.attrs.find((a) => a.key === "opener")!, "problem"), "Calls out a problem");
assert.equal(formatValue(hookTheme.attrs.find((a) => a.key === "text_by_2s")!, null), "Not seen");

// ---- Choosing videos -----------------------------------------------------------------------------
const vids: VideoSales[] = Array.from({ length: 30 }, (_, i) => ({
  video_ref: `7300000000000000${String(i).padStart(3, "0")}`, tiktok_id: `7300000000000000${String(i).padStart(3, "0")}`,
  creator: `c${i}`, caption: null, views: 10000 + i * 1000, gmv_usd: i < 25 ? (30 - i) * 20 : 0,
}));
vids.push({ video_ref: "x1", tiktok_id: null, creator: null, caption: null, views: 99999, gmv_usd: 9999 }); // no TikTok id: skipped
vids.push({ video_ref: "7300000000000099999", tiktok_id: "7300000000000099999", creator: null, caption: null, views: 200, gmv_usd: 500 }); // tiny reach: skipped
const c = cohorts(vids);
assert.equal([...c.values()].filter((x) => x === "top").length, 15);
assert.equal([...c.values()].filter((x) => x === "weak").length, 5);
assert.ok(!c.has("x1") && !c.has("7300000000000099999"));
assert.equal(c.get(vids[0].video_ref), "top");
const picks = pickVideos(vids, new Set([vids[0].video_ref]));
assert.equal(picks.length, 19, "recently broken-down videos are skipped");
assert.equal(picks[0].cohort, "top");
assert.equal(tiktokUrl("7300000000000000001", "maya.skin"), "https://www.tiktok.com/@maya.skin/video/7300000000000000001");
assert.equal(tiktokUrl("7300000000000000001", "bad handle!"), "https://www.tiktok.com/@tiktok/video/7300000000000000001");
assert.throws(() => tiktokUrl("x1a2", null));

// ---- Winners vs the rest --------------------------------------------------------------------------
const mk = (ref: string, productAt: number, text: boolean, opener: string): TeardownForCompare => ({
  video_ref: ref,
  themes: { hook: { product_first_s: productAt, text_by_2s: text, opener, evidence: [] }, structure: { evidence: [] }, stimulation: { evidence: [] }, sound: { evidence: [] }, tiktok_first: { evidence: [] }, production: { evidence: [] } } as TeardownForCompare["themes"],
});
const cohortOf = new Map<string, "top" | "weak">([["t1", "top"], ["t2", "top"], ["t3", "top"], ["t4", "top"], ["w1", "weak"], ["w2", "weak"], ["w3", "weak"]]);
const teardowns = [mk("t1", 1.2, true, "problem"), mk("t2", 1.5, true, "problem"), mk("t3", 1.4, true, "question"), mk("t4", 2.0, false, "problem"),
  mk("w1", 5.0, false, "other"), mk("w2", 4.6, false, "question"), mk("w3", 6.0, true, "other")];
const findings = compare(teardowns, cohortOf);
const prod = findings.find((f) => f.point === "product_first_s")!;
assert.equal(prod.top, "1.4s"); // median of 1.2, 1.4, 1.5, 2.0 = 1.45 -> 1.4 (one decimal)
assert.equal(prod.weak, "5.0s");
assert.ok(prod.small_sample);
const text = findings.find((f) => f.point === "text_by_2s")!;
assert.equal(text.top, "3 of 4");
assert.equal(text.weak, "1 of 3");
const opener = findings.find((f) => f.point === "opener")!;
assert.ok(opener.top.startsWith("Calls out a problem: 3 of 4"));
assert.ok(findings[0].gap >= findings[findings.length - 1].gap, "sorted by size of difference");
assert.equal(compare(teardowns.slice(0, 2), cohortOf).length, 0, "too few videos: no findings");
const head = headlineFindings(findings, 1);
assert.equal(head.filter((f) => f.theme === "hook").length, 1);
assert.match(findingsBlock(head), /^<teardown_findings>[\s\S]*\(small sample\)[\s\S]*<\/teardown_findings>$/);
assert.equal(findingsBlock([]), "");

// ---- Gemini schema: no anyOf/null unions left, nullable types expressed as type lists ----------
const js = JSON.stringify(toGeminiSchema(TeardownSchema));
assert.ok(!js.includes('"anyOf"'), "anyOf should be simplified for Gemini");
assert.ok(!js.includes('"$schema"'));
assert.ok(js.includes('["number","null"]'));
assert.ok(js.includes('"problem","question"') && /"other",null\]/.test(js), "nullable enums list null");

// ---- Gemini price change on 2027-01-01 ------------------------------------------------------------
assert.equal(costUsd("gemini-3.8-flash", 1_000_000, 0, new Date("2026-12-31T12:00:00Z")), 0.75);
assert.equal(costUsd("gemini-3.8-flash", 1_000_000, 0, new Date("2027-01-02T00:00:00Z")), 1.5);

// Every theme has at least 6 granular points.
for (const th of THEMES) assert.ok(th.attrs.length >= 6, `${th.key} needs more points`);
const _type: Teardown = parsed;
void _type;

// ---- Public mode: no sales export, rank library videos by engagement ------------------------------
const lib = libraryAsVideos([
  ...Array.from({ length: 8 }, (_, i) => ({ external_id: `74000000000000000${String(i).padStart(2, "0")}`, author_handle: `c${i}`, caption: null, views: 20000 + i * 5000, engagements: 500 + i * 900, engagement_rate: (500 + i * 900) / (20000 + i * 5000) })),
  { external_id: "not-an-id", author_handle: null, caption: null, views: 99999, engagements: 9999, engagement_rate: 0.1 },
]);
assert.equal(lib.length, 8, "rows without a TikTok id are dropped");
assert.equal(lib[3].gmv_usd, 500 + 3 * 900, "engagements stand in for sales when ranking");
assert.equal(chooseBasis(vids, lib), "sales", "sales wins when the brand has an export");
assert.equal(chooseBasis([], lib), "engagement");
assert.equal(chooseBasis([], lib.slice(0, 3)), null, "too few videos");
const libPicks = pickVideos(lib, new Set());
assert.equal(libPicks[0].video_ref, lib[7].video_ref, "most engagements first");
assert.ok(libPicks.some((p) => p.cohort === "weak"));
assert.match(findingsBlock(head, "engagement"), /ranked by engagement \(not sales/);
assert.ok(!findingsBlock(head, "engagement").includes("best sellers"));

console.log("ALL TEARDOWN TESTS PASSED");

// ---- Competitor runs: their best ("top") vs our best ("weak" slot) ----------------------------------
import { competitorCohorts } from "../../lib/teardown/compare.ts";
const cc = competitorCohorts(["t1", "t2", "t3"], ["w1", "w2", "w3"]);
assert.equal(cc.get("t1"), "top");
assert.equal(cc.get("w2"), "weak");
const theirFindings = compare(teardowns, cc);
assert.ok(theirFindings.find((f) => f.point === "product_first_s"), "competitor comparison produces findings");
const compPicks = pickVideos(lib, new Set(), 8, 8, 0);
assert.ok(compPicks.length === 8 && compPicks.every((p) => p.cohort === "top"), "competitor runs take only their best");
console.log("ALL COMPETITOR TESTS PASSED");
