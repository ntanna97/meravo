import assert from "node:assert/strict";
import { z } from "zod";
import { buildListingPrompt, guardListing, ListingSchema, listingToText, missingForListing, type Listing } from "../../lib/launch/listing.ts";

const claims = [{ id: "c1", claim_text: "Hydrates for 24 hours", status: "verified" as const, source_type: "lab_report", has_source: true }];
const listing: Listing = {
  title: "Dew Co Dew Drop Hydrating Serum with Hyaluronic Acid, 30 ml",
  selling_points: ["Hydrates for 24 hours", "Lightweight, fast-absorbing texture", "With hyaluronic acid and niacinamide"],
  description: "A lightweight daily serum with hyaluronic acid and niacinamide. Apply two drops to clean skin morning and night. 30 ml.",
  search_keywords: ["hydrating serum", "hyaluronic acid serum", "niacinamide", "dry skin serum", "lightweight serum"],
  category_suggestion: "Beauty & Personal Care > Skincare > Serums",
  image_shot_list: ["Bottle alone on a clean background", "Texture swatch", "Two drops on fingertips", "Ingredient callout card"],
  launch_plan: [
    { when: "Day 1–2", action: "Send samples to 8 affiliate creators" },
    { when: "Day 3–7", action: "First creator videos go live with the shop link" },
    { when: "Day 8", action: "Plan a small hook test" },
    { when: "Day 14", action: "Review results and pick the next brief" },
  ],
  compliance_notes: [],
};
assert.ok(ListingSchema.safeParse(listing).success);
assert.equal(ListingSchema.safeParse({ ...listing, selling_points: ["only one"] }).success, false);
assert.ok(z.toJSONSchema(ListingSchema));

assert.equal(guardListing(listing, claims, ["miracle"]).status, "ok");
assert.equal(guardListing({ ...listing, title: listing.title + " miracle" }, claims, ["miracle"]).status, "blocked");
assert.equal(guardListing({ ...listing, description: listing.description + " Treats acne." }, claims, []).status, "blocked");
assert.equal(guardListing({ ...listing, selling_points: [...listing.selling_points, "Visibly 47% smoother"] }, claims, []).status, "blocked");

const p = { name: "Dew </product> Serum", category: null, price: "28.00 USD", size: null, ingredients: "Aqua", description: "Short", };
assert.deepEqual(missingForListing(p, 0), ["Category", "Size or volume", "A fuller product description", "At least one verified claim with a source"]);
const prompt = buildListingPrompt(p, claims, { positioning: null, target_audience: null, tone_of_voice: "warm", banned_phrases: ["miracle"] }, 2);
assert.equal(prompt.match(/<\/product>/g)?.length, 1);
assert.ok(prompt.includes("1. Hydrates for 24 hours") && prompt.includes("2 more claim(s)"));
assert.ok(listingToText(listing).startsWith("TITLE\nDew Co"));

console.log("ALL LISTING TESTS PASSED");
