import assert from "node:assert/strict";
import { brandScore, productScore } from "../../lib/completeness.ts";

assert.equal(brandScore(null).percent, 0);
assert.equal(brandScore(null).missing.length, 6);
const full = brandScore({
  positioning: "x", target_audience: "y", tone_of_voice: "z",
  banned_phrases: ["cure"], channel_priorities: ["tiktok_shop"], monthly_budget: "unsure",
});
assert.equal(full.percent, 100);
assert.equal(brandScore({ positioning: "  ", target_audience: null, tone_of_voice: "ok", banned_phrases: [], channel_priorities: [], monthly_budget: null }).percent, 17);
const p = productScore({ category: "Serum", price_cents: 0, size: null, ingredients: "Aqua", description: null, verified_claims: 0 });
assert.equal(p.percent, 50); // price 0 counts as filled
assert.deepEqual(p.missing, ["Size", "Description", "At least one verified claim"]);
console.log("ALL COMPLETENESS TESTS PASSED");
