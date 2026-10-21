import assert from "node:assert/strict";
import { attribute, brandName, extraUnits, jumpsToSearch, linkType, postedDayNY, productQuery, topMovers, unitsPer1k } from "../../lib/market/attribution.ts";

assert.equal(productQuery("Dew Co Glow Serum 30ml with Niacinamide 10%", "Dew Co"), "dew co glow serum niacinamide");
assert.equal(productQuery("Hydrating Moisturizer 2 Pack", null), "hydrating moisturizer");
assert.ok(productQuery("x".repeat(200), "Brand").length <= 60);

const base = { caption: null, hashtags: [] as string[], author_handle: null, author_name: null, has_shop_product: true };
assert.equal(linkType({ ...base, raw: { anchors: [{ id: "1729527313880355335" }] } }, "1729527313880355335", "Dew Co"), "anchor");
assert.equal(linkType({ ...base, raw: { id: "17295273138803553351" } }, "1729527313880355335", null), null, "a longer number is not the id");
assert.equal(linkType({ ...base, raw: {}, caption: "my fave #dewco serum" }, "1", "Dew Co"), "search");
assert.equal(linkType({ ...base, raw: {}, author_handle: "dew.co.official" }, "1", "Dew Co"), "search");
assert.equal(linkType({ ...base, raw: {}, caption: "my fave serum" }, "1", "Dew Co"), null, "brand not named");
assert.equal(linkType({ ...base, raw: {}, caption: "dew co", has_shop_product: false }, "1", "Dew Co"), null, "no shop link");
assert.equal(linkType({ ...base, raw: {}, caption: "dew co" }, "1", null), null, "unknown brand");

assert.equal(brandName(null, "Dew Co Official Store"), "Dew Co");
assert.equal(brandName("CeraVe", "x"), "CeraVe");
assert.equal(brandName(null, "Shop"), null);
assert.equal(postedDayNY("2026-10-22T02:00:00Z"), "2026-10-21");
assert.equal(postedDayNY(null), null);

const jump = { date: "2026-10-10", units: 500, baseline: 100 };
assert.equal(extraUnits(jump), 400);
const credits = attribute(jump, [
  { videoId: "a", postedDay: "2026-10-09", views: 200_000, link: "anchor" }, // weight 150k
  { videoId: "b", postedDay: "2026-10-10", views: 50_000, link: "search" },  // weight 50k
  { videoId: "c", postedDay: "2026-10-01", views: 9_000_000, link: "anchor" }, // too early
  { videoId: "d", postedDay: "2026-10-11", views: 9_000_000, link: "anchor" }, // after the jump
  { videoId: "a", postedDay: "2026-10-09", views: 200_000, link: "anchor" }, // duplicate
]);
assert.equal(credits.length, 2);
assert.equal(credits[0].videoId, "a");
assert.equal(credits[0].share, 0.75);
assert.equal(credits[0].estUnits, 300);
assert.equal(credits[0].confidence, "high");
assert.equal(credits[1].estUnits, 100);
assert.equal(credits[1].confidence, "low");
assert.equal(credits[0].candidates, 2);
assert.ok(Math.abs(credits.reduce((s, c) => s + c.estUnits, 0) - 400) < 0.5, "shares add up to the extra units");
assert.deepEqual(attribute(jump, []), [], "unexplained jump");
assert.deepEqual(attribute({ date: "2026-10-10", units: 50, baseline: 60 }, [{ videoId: "a", postedDay: "2026-10-10", views: 1, link: "search" }]), []);
assert.equal(attribute(jump, [{ videoId: "z", postedDay: "2026-10-10", views: null, link: "search" }])[0].confidence, "medium", "only candidate");

const picks = jumpsToSearch(
  [
    { productId: "p1", jumps: [{ date: "2026-10-18", units: 300, baseline: 50, ratio: 6 }, { date: "2026-10-01", units: 900, baseline: 10, ratio: 90 }] },
    { productId: "p2", jumps: [{ date: "2026-10-20", units: 1000, baseline: 100, ratio: 10 }, { date: "2026-10-19", units: 100, baseline: 20, ratio: 5 }] },
  ],
  new Set(["p2|2026-10-19"]), "2026-10-21",
);
assert.deepEqual(picks.map((p) => `${p.productId}|${p.jump.date}`), ["p2|2026-10-20", "p1|2026-10-18"], "recent, unsearched, biggest first");
assert.equal(jumpsToSearch([{ productId: "p", jumps: [jump, { ...jump, date: "2026-10-11" }] }], new Set(), "2026-10-12", 7, 1).length, 1);

assert.equal(unitsPer1k(30, 10_000), 3);
assert.equal(unitsPer1k(30, null), null);
const movers = topMovers([
  { video_id: "a", est_units: "100.5", confidence: "low" },
  { video_id: "a", est_units: 50, confidence: "high" },
  { video_id: "b", est_units: 120, confidence: "medium" },
]);
assert.deepEqual(movers[0], { video_id: "a", est_units: 150.5, jumps: 2, best: "high" });
assert.equal(movers[1].video_id, "b");
console.log("ALL MARKET ATTRIBUTION TESTS PASSED");
