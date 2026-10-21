import assert from "node:assert/strict";
import { predictionCheck, reportCard } from "../../lib/market/prediction.ts";

// Brand average without the idea's videos: $20 per 1,000 views.
const shop = [
  { tiktok_id: "1001", views: 20_000, gmv: 600 }, // idea video: $30 per 1k
  { tiktok_id: "1002", views: 10_000, gmv: 300 }, // idea video: $30 per 1k
  { tiktok_id: "2001", views: 50_000, gmv: 1000 },
  { tiktok_id: "2002", views: 50_000, gmv: 1000 },
  { tiktok_id: null, views: 0, gmv: 0 },
];
const c = predictionCheck(1.4, ["1001", "1002", "9999"], shop);
assert.equal(c.status, "ready");
if (c.status === "ready") {
  assert.equal(c.videos, 2);
  assert.equal(c.views, 30_000);
  assert.equal(c.actual, 1.5, "$30 vs $20 per 1,000 views");
  assert.equal(c.verdict, "right");
}
const wrong = predictionCheck(0.7, ["1001", "1002"], shop);
assert.equal(wrong.status === "ready" && wrong.verdict, "wrong");
assert.equal(predictionCheck(null, ["1001", "1002"], shop).status === "ready" && (predictionCheck(null, ["1001", "1002"], shop) as { verdict: null }).verdict, null, "unscored ideas show results but no verdict");
assert.equal(predictionCheck(1.2, [], shop).status, "no_posts");
assert.equal(predictionCheck(null, [], shop).status, "not_scored");
assert.equal(predictionCheck(1.2, ["7777"], shop).status, "no_sales_data", "post not in the sales upload yet");
assert.equal(predictionCheck(1.2, ["1002"], [{ tiktok_id: "1002", views: 4000, gmv: 50 }, ...shop.slice(2)]).status, "too_early");

const card = reportCard([
  { title: "A", check: c },
  { title: "B", check: wrong },
  { title: "C", check: predictionCheck(1.2, ["7777"], shop) },
  { title: "D", check: predictionCheck(1.2, [], shop) },
]);
assert.equal(card.judged, 2);
assert.equal(card.right, 1);
assert.deepEqual(card.misses.map((m) => m.title), ["B"]);
assert.equal(card.waiting, 1);
console.log("ALL PREDICTION CHECK TESTS PASSED");
