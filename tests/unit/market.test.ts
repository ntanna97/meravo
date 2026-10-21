import assert from "node:assert/strict";
import { dailyUnits, detectJumps, mapMarketProduct, snapshotInput, summarise, todayNY, unitsOver } from "../../lib/market/sales.ts";

const p = mapMarketProduct({
  product_id: "1729527313880355335", title: "Glow Serum 30ml", sold_count: 1303951, price: 19.47, currency: "USD", rating: 4.5,
  review_count: 94407, brand: "Dew Co", shop_name: "Dew Co Official", shop_url: "https://shop.tiktok.com/us/store/dew-co/7495794203056835079",
  categories: ["Beauty & Personal Care", "Skincare"], url: "https://shop.tiktok.com/us/pdp/glow/1729527313880355335", source: "face serum",
})!;
assert.equal(p.external_id, "1729527313880355335");
assert.equal(p.sold_count, 1303951);
assert.equal(p.shop_external_id, "7495794203056835079");
assert.equal(p.found_by, "face serum");
assert.equal(mapMarketProduct({ product_id: "1729527313880355336", title: "Phone case", sold_count: 10, categories: ["Phones & Electronics"] }), null, "not skincare");
assert.equal(mapMarketProduct({ product_id: "abc", title: "x", sold_count: 1 }), null);
assert.equal(mapMarketProduct({ product_id: "1729527313880355337", title: "x", sold_count: "1,204" })?.sold_count, 1204);
assert.equal(mapMarketProduct({ product_id: "1729527313880355338", title: "x", sold_count: 5, url: "javascript:alert(1)" })?.url, null);
assert.equal((snapshotInput() as { scrapeProductDetails: boolean }).scrapeProductDetails, false);

const snaps = [
  { date: "2026-10-01", sold: 1000 }, { date: "2026-10-02", sold: 1040 }, { date: "2026-10-03", sold: 1080 },
  { date: "2026-10-04", sold: 1120 }, { date: "2026-10-06", sold: 1200 }, // two-day gap: 40/day
  { date: "2026-10-07", sold: 1600 }, // jump: 400 vs ~40
  { date: "2026-10-08", sold: 1590 }, // a return: counts as 0
];
const d = dailyUnits(snaps);
assert.deepEqual(d.map((x) => x.units), [40, 40, 40, 40, 400, 0]);
assert.equal(d[3].days, 2);
const j = detectJumps(d);
assert.equal(j.length, 1);
assert.equal(j[0].date, "2026-10-07");
assert.equal(j[0].baseline, 40);
assert.equal(j[0].ratio, 10);
assert.equal(detectJumps([{ date: "2026-10-02", units: 500, days: 1 }]).length, 0, "needs some history first");
assert.equal(detectJumps(d, { minUnits: 1000 }).length, 0);
assert.equal(unitsOver(snaps, 7), 590);
assert.equal(unitsOver(snaps, 28), null);
const s = summarise(snaps);
assert.equal(s.historyDays, 7);
assert.equal(s.lastDay, 0);
assert.equal(todayNY(new Date("2026-10-22T03:30:00Z")), "2026-10-21");
console.log("ALL MARKET TESTS PASSED");
