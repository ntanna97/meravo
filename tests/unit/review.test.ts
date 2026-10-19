import assert from "node:assert/strict";
import { TAXONOMY } from "../../lib/content/tags.ts";
import { describeChanges, parseReviewForm, RUBRIC_VERSION } from "../../lib/content/review.ts";

const form = (entries: [string, string][]) => {
  const fd = new FormData();
  for (const [k, v] of entries) fd.append(k, v);
  return fd;
};

assert.ok(RUBRIC_VERSION >= 1);

// Approve: labels ignored (the database copies the AI's), note kept.
let r = parseReviewForm(form([["decision", "approve"], ["hook_type", "faked"], ["note", "  spot on  "]]), TAXONOMY);
assert.ok(r.ok);
if (r.ok) {
  assert.equal(r.value.decision, "approve");
  assert.equal(r.value.hook_type, null);
  assert.equal(r.value.note, "spot on");
}

// Unknown decision rejected, including prototype tricks.
assert.equal(parseReviewForm(form([["decision", "delete"]]), TAXONOMY).ok, false);
assert.equal(parseReviewForm(form([["decision", "toString"]]), TAXONOMY).ok, false);

// Correct: every single-choice label required and must be a known value.
const good: [string, string][] = [
  ["decision", "correct"], ["hook_type", "pov"], ["format", "grwm"], ["demo_style", "texture_shot"],
  ["cta", "shop_link"], ["creator_type", "esthetician"], ["tone", "educational"],
];
r = parseReviewForm(form([...good, ["claim_types", "sensory"], ["claim_types", "efficacy"], ["claim_types", "efficacy"], ["claim_types", "made_up"], ["has_discount", "on"]]), TAXONOMY);
assert.ok(r.ok);
if (r.ok) {
  assert.equal(r.value.format, "grwm");
  assert.deepEqual(r.value.claim_types, ["efficacy", "sensory"]); // deduped, sorted, unknown dropped
  assert.equal(r.value.has_discount, true);
  assert.equal(r.value.mentions_price, false);
}
const bad = good.map(([k, v]) => (k === "tone" ? [k, "constructor"] : [k, v])) as [string, string][];
assert.equal(parseReviewForm(form(bad), TAXONOMY).ok, false);
assert.equal(parseReviewForm(form(good.filter(([k]) => k !== "cta")), TAXONOMY).ok, false);

// Long notes are trimmed to 1000 characters.
r = parseReviewForm(form([["decision", "unusable"], ["note", "x".repeat(5000)]]), TAXONOMY);
assert.ok(r.ok && r.value.note?.length === 1000);

assert.equal(describeChanges(["hook_type", "claim_types"]), "hook, claims");

console.log("ALL REVIEW TESTS PASSED");
