import assert from "node:assert/strict";
import { buildOutreachPrompt, guardOutreach, OutreachSchema, type VideoIn } from "../../lib/creators/outreach.ts";

const terms = { commission_pct: 20, max_commission_pct: 25, flat_fee_usd: null, max_flat_fee_usd: 150 };
const videos: VideoIn[] = [
  { caption: "GRWM comparing 5 lip products, texture check", transcript: "look at the texture on my hand", views: 50000, posted_at: "2026-10-01", labels: "Tutorial · texture shot" },
];
const good = "Hey Maya! Saw your recent GRWM where you compared lip products and actually showed the texture. We're launching a lip treatment and think your hands-on style fits. We'd love to send you one to try, with a 20% TikTok Shop commission if you decide to post. Interested?";
let g = guardOutreach(good, { terms, claims: [], banned: [], refs: [{ video: 1, detail: "compared lip products, showed texture" }], videos });
assert.equal(g.status, "ok", JSON.stringify(g.findings));

// Personal detail with no real video behind it = blocked.
g = guardOutreach(good, { terms, claims: [], banned: [], refs: [], videos });
assert.equal(g.status, "blocked");
assert.ok(g.findings.some((f) => f.code === "invented_detail"));
// A ref to a video that doesn't exist = blocked; a detail not in the video = flagged.
assert.equal(guardOutreach(good, { terms, claims: [], banned: [], refs: [{ video: 4, detail: "x" }], videos }).status, "blocked");
assert.equal(guardOutreach(good, { terms, claims: [], banned: [], refs: [{ video: 1, detail: "skiing holiday" }], videos }).status, "flagged");

// Offer above the limit = blocked; different but within limit = flagged; no limit = blocked.
assert.ok(guardOutreach(good.replace("20%", "30%"), { terms, claims: [], banned: [] }).findings.some((f) => f.code === "over_limit"));
assert.equal(guardOutreach(good.replace("20%", "22%"), { terms, claims: [], banned: [] }).findings.find((f) => f.code === "offer_mismatch")?.level, "flag");
assert.equal(guardOutreach(good.replace("20%", "22%"), { terms: { ...terms, max_commission_pct: null }, claims: [], banned: [] }).status, "blocked");
assert.ok(guardOutreach("Hi! We'd pay $500 for a video about our serum, would you like one to try?", { terms, claims: [], banned: [] }).findings.some((f) => f.code === "over_limit"));
// A claim's percentage is fine.
assert.ok(!guardOutreach("Hi! Our serum has 4% niacinamide and we'd love you to try it, with 20% commission.", { terms, claims: [{ id: "c", claim_text: "Contains 4% niacinamide", status: "verified", source_type: "lab_report", has_source: true }], banned: [] }).findings.length);

// Wording rules, placeholders, missing offer.
assert.ok(guardOutreach("Hi! Our serum cures acne, 20% commission.", { terms, claims: [], banned: [] }).findings.some((f) => f.code === "medical_wording"));
assert.ok(guardOutreach("Hi! A miracle serum, 20% commission.", { terms, claims: [], banned: ["miracle"] }).findings.some((f) => f.code === "banned_word"));
assert.ok(guardOutreach("Hi [NAME], try our serum with 20% commission.", { terms, claims: [], banned: [] }).findings.some((f) => f.code === "placeholder"));
assert.ok(guardOutreach("Hi! Would you like to try our serum?", { terms, claims: [], banned: [] }).findings.some((f) => f.code === "no_offer"));
// Edited text (no refs available) with personal wording = flagged, not blocked.
assert.equal(guardOutreach("Loved your video! 20% commission, want to try?", { terms, claims: [], banned: [] }).status, "flagged");

// Prompt carries the offer and the videos; the schema converts.
const p = buildOutreachPrompt({
  brand: { name: "Dew Co", tone: null, positioning: null }, product: { name: "Lip Dew", category: "lip" }, claims: [],
  idea: null, offer: { commission_pct: 20, flat_fee_usd: null, deliverable: null }, creator: { handle: "maya", name: "Maya", bio: null },
  videos, preferences: null, history: [],
});
assert.ok(p.includes("Commission: 20%") && p.includes("[1]") && p.includes("No required deliverable"));
assert.ok(OutreachSchema.safeParse({ message: good, personal_refs: [{ video: 1, detail: "x" }], fit_reason: "x", brief_points: [] }).success);
console.log("ALL OUTREACH TESTS PASSED");
